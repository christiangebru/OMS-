/*
 * One change to an order at a time. Without this, two saves at the same moment
 * each work from what was there before the other, and one is lost.
 */

/** Wait for anyone else changing this order. Held until the transaction ends. */
export async function lockOrder(tx, orderDbId) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderDbId} FOR NO KEY UPDATE`;
}

/** Where a garment is, as one comparable value. */
export async function scanState(client, itemId) {
  const cps = await client.stageCheckpoint.findMany({
    where: { orderItemId: itemId },
    select: { id: true, checkedOutAt: true },
    orderBy: { id: "asc" }
  });
  return cps.map((c) => `${c.id}:${c.checkedOutAt ? 1 : 0}`).join();
}

/** Lock the garment's order, and stop if the garment moved since `seen` was read. */
export async function lockUnmoved(tx, item, seen) {
  await lockOrder(tx, item.order);
  if ((await scanState(tx, item.id)) !== seen) {
    throw Object.assign(new Error("This garment was just scanned. Check where it is now."), { status: 409 });
  }
}
