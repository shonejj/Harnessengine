# AWS Lambda MicroVMs

Two images for the `lambda-microvm` providers (`src/core/plugins/sandboxes/lambda-microvm.ts`). Each project gets its own Firecracker microVM, run by AWS Lambda:

| Provider | Image | What's inside |
| --- | --- | --- |
| AWS Lambda MicroVM | `images/agent` → `harnessengine-agent` | Claude Code, Codex, Copilot, OpenCode, Node.js 22, Python 3, git, gcc |
| AWS Lambda MicroVM + Docker | `images/docker` → `harnessengine-docker` | the same, plus Docker Engine, Docker Compose and Buildx running inside the VM |

Both images run `sandbox-agent.mjs` on port 8080. The dashboard drives it over the MicroVM's HTTPS endpoint, using a short-lived `X-aws-proxy-auth` token. It picks a port inside the VM with `X-aws-proxy-port`, which is how agent bridges and your apps are reached.

| Dashboard action | Lambda call |
| --- | --- |
| create | `RunMicrovm` (8-hour lifetime, pauses when idle, wakes on the next request) |
| Pause | `SuspendMicrovm`: memory and disk are kept |
| Start | `ResumeMicrovm` |
| Delete | `TerminateMicrovm` |

Lambda has no API to snapshot a running MicroVM, so these providers don't offer snapshot or restore. A MicroVM lives for at most 8 hours. After that, the next run starts a fresh VM from the image and provisions the workspace again, so commit and push work you want to keep.

## Setup

You need a region where Lambda MicroVMs are available, an S3 bucket in that region, and two IAM roles.

1. **Build role**: Lambda assumes it while building an image. It needs `s3:GetObject` on the bucket.
2. **Dashboard credentials**: an IAM user or the role of the server running the dashboard. It needs:
   - `lambda:RunMicrovm`, `lambda:GetMicrovm`, `lambda:SuspendMicrovm`, `lambda:ResumeMicrovm`, `lambda:TerminateMicrovm` and `lambda:CreateMicrovmAuthToken`;
   - to build images: `lambda:CreateMicrovmImage`, `lambda:UpdateMicrovmImage`, `lambda:GetMicrovmImage`, `lambda:GetMicrovmImageVersion`, `lambda:ListManagedMicrovmImages`, `iam:PassRole` on the build role, and `s3:PutObject` on the bucket.

   Check the exact action names and the build role's trust policy against the Lambda MicroVMs security guide.
3. **Build the images.** This takes a few minutes per image:

   ```bash
   npm run microvm:build -- --bucket my-bucket --role arn:aws:iam::123456789012:role/microvm-build
   # options: --image agent|docker|all  --memory 4096 (MiB; 1 vCPU per 2 GiB)  --arch arm64|x86_64  --region us-east-1
   ```

4. **Configure the providers** under **Environments → Providers**: the region and the image name. Alternatively, set `AWS_REGION`, `LAMBDA_MICROVM_IMAGE` and `LAMBDA_MICROVM_DOCKER_IMAGE`. Access keys are optional: without them, the server's own AWS credentials are used.

## Notes

- **CPU and memory are set on the image** (`--memory`), not per VM. To offer several sizes, build one image per size.
- **Port 8080 belongs to the sandbox agent.** Run apps on other ports.
- **Running Docker inside the VM needs extra capabilities.** The build script builds the Docker image with `additionalOsCapabilities: ["ALL"]`. `start.sh` starts containerd and dockerd before the agent, so the daemon is already up in the snapshot every VM starts from.
- **DNS inside nested containers is unverified.** Lambda MicroVMs block outbound UDP by default. `start.sh` therefore gives containers the VM's resolver and the `use-vc` option (DNS over TCP), which glibc-based images honour and musl/Alpine images don't. Check this on a real VM before relying on it.
- **Supporting files:**
  - `sandbox-agent.mjs` has no dependencies and serves the same API as the Cloudflare gateway (`src/core/plugins/sandboxes/http-session.ts`).
  - The build script zips each image folder together with `sandbox-agent.mjs` and uploads the zip to S3.
