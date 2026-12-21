export function aggregateItemSales(orders) {
  const items = new Map();

  for (const [orderIndex, order] of (orders || []).entries()) {
    if (!Array.isArray(order?.items)) continue;
    const orderKey = order.id ?? orderIndex;
    for (const line of order.items) {
      const name = typeof line?.name === "string" ? line.name.trim() : "";
      const quantity = Number(line?.quantity);
      if (!name || !Number.isSafeInteger(quantity) || quantity <= 0) continue;

      const id =
        typeof line.menu_item_id === "string" && line.menu_item_id
          ? line.menu_item_id
          : name.toLocaleLowerCase("en");
      const lineTotal = Number(
        line.line_total_inr ?? Number(line.unit_price_inr) * quantity
      );
      if (!Number.isSafeInteger(lineTotal) || lineTotal < 0) continue;

      let item = items.get(id);
      if (!item) {
        item = { id, name, quantity: 0, salesInr: 0, orderKeys: new Set() };
        items.set(id, item);
      }
      item.quantity += quantity;
      item.salesInr += lineTotal;
      item.orderKeys.add(orderKey);
    }
  }

  return [...items.values()]
    .map(({ orderKeys, ...item }) => ({ ...item, orders: orderKeys.size }))
    .sort((a, b) => b.quantity - a.quantity || b.salesInr - a.salesInr)
    .slice(0, 5);
}
