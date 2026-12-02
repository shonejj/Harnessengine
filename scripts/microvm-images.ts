/**
 * Builds the Harnessengine images for AWS Lambda MicroVMs.
 *
 *   npm run microvm:build -- --bucket <s3-bucket> --role <build-role-arn> [options]
 *
 *   --image agent|docker|all   which image to build (default: all)
 *   --region <region>          default: AWS_REGION or us-east-1
 *   --memory <MiB>             VM memory; CPU follows at 1 vCPU per 2 GiB (default: 4096 = 2 vCPU)
 *   --arch arm64|x86_64        default: arm64
 *   --base-image <arn>         managed base image (default: the newest AL2023 one)
 *
 * For each image it zips infra/lambda-microvm/images/<image>/ together with
 * sandbox-agent.mjs, uploads the zip to S3, creates the MicroVM image (or a
 * new version of it) and waits for the build. Lambda runs the Dockerfile,
 * starts the agent and snapshots the VM; projects then launch from that
 * snapshot. Credentials come from the usual AWS chain (env, profile, role).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { parseArgs } from 'node:util';

const ROOT = join(import.meta.dirname, '..', 'infra', 'lambda-microvm');

const IMAGES = {
  agent: { name: 'harnessengine-agent', env: 'LAMBDA_MICROVM_IMAGE', capabilities: [] as 'ALL'[] },
  // dockerd needs the full capability set inside the VM.
  docker: { name: 'harnessengine-docker', env: 'LAMBDA_MICROVM_DOCKER_IMAGE', capabilities: ['ALL'] as 'ALL'[] },
};

/** Minimal zip writer (deflate), so the script needs no `zip` binary. */
export function zip(files: Array<{ name: string; data: Buffer; mode: number }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const body = deflateRawSync(f.data);
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0x21, 12); // 1980-01-01, so the zip (and its hash) is reproducible
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, so the file mode is kept
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((0o100000 | f.mode) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** The image's build context: its directory plus the shared sandbox agent. */
export function buildContext(image: keyof typeof IMAGES) {
  const dir = join(ROOT, 'images', image);
  const paths = [...readdirSync(dir).map((f) => join(dir, f)), join(ROOT, 'sandbox-agent.mjs')];
  return zip(
    paths
      .map((p) => ({ name: p.split('/').pop()!, data: readFileSync(p), mode: statSync(p).mode & 0o777 }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { values } = parseArgs({
    options: {
      bucket: { type: 'string' },
      role: { type: 'string' },
      image: { type: 'string', default: 'all' },
      region: { type: 'string', default: process.env.AWS_REGION || 'us-east-1' },
      memory: { type: 'string', default: '4096' },
      arch: { type: 'string', default: 'arm64' },
      'base-image': { type: 'string' },
    },
  });
  if (!values.bucket || !values.role) {
    console.error('Usage: npm run microvm:build -- --bucket <s3-bucket> --role <build-role-arn> [--image agent|docker|all]');
    process.exit(1);
  }
  const which = values.image === 'all' ? (['agent', 'docker'] as const) : [values.image as keyof typeof IMAGES];
  if (which.some((i) => !(i in IMAGES))) throw new Error(`--image must be agent, docker or all`);
  const architecture = values.arch === 'x86_64' ? 'X86_64' : 'ARM_64';

  const mv = await import('@aws-sdk/client-lambda-microvms');
  const s3sdk = await import('@aws-sdk/client-s3');
  const lambda = new mv.LambdaMicrovmsClient({ region: values.region });
  const s3 = new s3sdk.S3Client({ region: values.region });

  let baseImageArn = values['base-image'];
  if (!baseImageArn) {
    const { items = [] } = await lambda.send(new mv.ListManagedMicrovmImagesCommand({}));
    const al2023 = items.filter((i) => /al2023/i.test(i.imageArn ?? ''));
    baseImageArn = (al2023.length ? al2023 : items).sort((a, b) => +(b.createdAt ?? 0) - +(a.createdAt ?? 0))[0]?.imageArn;
    if (!baseImageArn) throw new Error('No managed base image found; pass --base-image');
    console.log(`Base image: ${baseImageArn}`);
  }

  for (const key of which) {
    const spec = IMAGES[key];
    const body = buildContext(key);
    const s3Key = `harnessengine/microvm/${spec.name}-${createHash('sha256').update(body).digest('hex').slice(0, 12)}.zip`;
    await s3.send(new s3sdk.PutObjectCommand({ Bucket: values.bucket, Key: s3Key, Body: body, ContentType: 'application/zip' }));
    console.log(`\n${spec.name}: uploaded s3://${values.bucket}/${s3Key} (${body.length} bytes)`);

    const params = {
      baseImageArn,
      buildRoleArn: values.role,
      description: `Harnessengine ${key} image`,
      codeArtifact: { uri: `s3://${values.bucket}/${s3Key}` },
      cpuConfigurations: [{ architecture: architecture as 'ARM_64' | 'X86_64' }],
      resources: [{ minimumMemoryInMiB: Number(values.memory) }],
      additionalOsCapabilities: spec.capabilities.length ? spec.capabilities : undefined,
    };
    const exists = await lambda.send(new mv.GetMicrovmImageCommand({ imageIdentifier: spec.name })).catch((e) => {
      if (e?.name === 'ResourceNotFoundException') return undefined;
      throw e;
    });
    const res = exists
      ? await lambda.send(new mv.UpdateMicrovmImageCommand({ imageIdentifier: spec.name, ...params }))
      : await lambda.send(new mv.CreateMicrovmImageCommand({ name: spec.name, ...params }));
    const version = res.imageVersion!;
    console.log(`${spec.name}: building version ${version} (this takes a few minutes)…`);

    for (;;) {
      await sleep(10_000);
      const v = await lambda.send(new mv.GetMicrovmImageVersionCommand({ imageIdentifier: spec.name, imageVersion: version }));
      if (v.state === 'SUCCESSFUL') break;
      if (v.state === 'FAILED') throw new Error(`${spec.name} version ${version} failed: ${v.stateReason ?? 'see the build logs in CloudWatch'}`);
      process.stdout.write('.');
    }
    console.log(`\n${spec.name}: ready. Set ${spec.env}=${spec.name} (or enter it under Environments → Providers).`);
  }
}

// Run only when executed directly (tests import the zip helpers).
if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  main().catch((e) => {
    console.error(e?.message ?? e);
    process.exit(1);
  });
}
