import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { cutSize, mergePlan } from "./fabric.js";
import { resolveStageSequence } from "./stageSequence.js";

/**
 * The new cut size after a garment is edited, or undefined to leave it: a size
 * chosen by hand stays unless the measurements now point to a different size.
 */
export async function resizedCut(before, after, client) {
  const settings = await client.pricingSettings.findUnique({ where: { tenantId: DEFAULT_TENANT_ID } });
  const plan = mergePlan(settings?.fabric);
  const sizeOf = async (item) => {
    const info = await resolveStageSequence(item.clothingType, item.clothingCode);
    return cutSize(item, info.key, plan);
  };
  if (after.fabricSize) return sizeOf(after);
  const next = { ...before, ...after, fabricSize: undefined, measurements: after.measurements ?? before.measurements };
  const now = await sizeOf(next);
  return now === (await sizeOf({ ...before, fabricSize: undefined })) ? undefined : now || null;
}
