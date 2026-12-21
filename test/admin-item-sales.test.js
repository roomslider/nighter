import test from "node:test";
import assert from "node:assert/strict";
import { aggregateItemSales } from "../lib/admin-item-sales.js";

test("aggregates delivered order lines by menu item and ranks by units", () => {
  const items = aggregateItemSales([
    {
      id: "order-1",
      items: [
        {
          menu_item_id: "roll",
          name: "Chicken Roll",
          quantity: 2,
          line_total_inr: 240
        },
        {
          menu_item_id: "drink",
          name: "Lime Soda",
          quantity: 1,
          unit_price_inr: 50
        }
      ]
    },
    {
      id: "order-2",
      items: [
        {
          menu_item_id: "roll",
          name: "Chicken Roll",
          quantity: 1,
          line_total_inr: 120
        }
      ]
    }
  ]);

  assert.deepEqual(items, [
    {
      id: "roll",
      name: "Chicken Roll",
      quantity: 3,
      salesInr: 360,
      orders: 2
    },
    { id: "drink", name: "Lime Soda", quantity: 1, salesInr: 50, orders: 1 }
  ]);
});

test("ignores malformed lines and limits the response to five items", () => {
  const orders = [
    {
      id: "order-1",
      items: [
        { name: "Invalid quantity", quantity: 0, line_total_inr: 100 },
        ...Array.from({ length: 6 }, (_, index) => ({
          menu_item_id: `item-${index}`,
          name: `Item ${index}`,
          quantity: index + 1,
          line_total_inr: (index + 1) * 10
        }))
      ]
    }
  ];

  const items = aggregateItemSales(orders);

  assert.equal(items.length, 5);
  assert.equal(items[0].name, "Item 5");
  assert.equal(items[4].name, "Item 1");
});
