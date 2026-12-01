/**
 * The capabilities services hand to plugins (`PlatformContext`), so sandbox
 * plugins never import the database or other services.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import type { PlatformContext } from '@/core/types';
import { sendCommand } from '@/core/services/nodes/channel';
import { CLAIMING, createEnrollmentToken, sha256 } from '@/core/services/nodes';
import { publicUrl } from '@/core/services/settings/general';

const ENROLL_WAIT_MS = 10 * 60_000;

export const platform: PlatformContext = {
  sendToNode: (nodeId, type, payload, timeoutMs = 120_000) => sendCommand(nodeId, type, payload, { timeoutMs }).result,
  async enrollNode(name) {
    const token = await createEnrollmentToken(name, 0.5);
    const hash = sha256(token);
    return {
      token,
      async waitForNode(signal) {
        const deadline = Date.now() + ENROLL_WAIT_MS;
        while (Date.now() < deadline) {
          signal?.throwIfAborted();
          const row = await db.query.enrollmentTokens.findFirst({ where: eq(schema.enrollmentTokens.tokenHash, hash) });
          if (row?.usedByNode && row.usedByNode !== CLAIMING) return row.usedByNode;
          await new Promise((r) => setTimeout(r, 5000));
        }
        throw new Error(`"${name}" did not connect back within ${ENROLL_WAIT_MS / 60_000} minutes`);
      },
    };
  },
  publicUrl: () => publicUrl(),
};
