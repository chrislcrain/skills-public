# Build Truing Stand: a service history app for a bike repair shop

*This is a worked example of a builder prompt. The shop, people and numbers are invented.*

## What this is and who it is for

Truing Stand helps a small independent repair shop remember every bike it works on.
Today that memory is spread across paper tickets, supplier invoices and the head
mechanic. The app puts it in one place and points out what needs attention: a
chain wearing out too fast, a part under recall, a repair waiting on an order.

The users are the owner, the mechanics and the front desk. Mechanics have dirty
hands and use a tablet at the stand, so favor large buttons, short labels and
screens that answer one question each.

## Hard rules

- Store a customer's name and one way to reach them, nothing else: no home
  address, no birthday, no card details.
- The bike is the center of the app, not its owner. Bikes are sold, and the
  service history should stay with the bike.

## The data model

Everything is stored in one small typed graph. Please build it as described,
because the insights, the role views and the "show me why" links depend on it.

- **Nodes** are things with identity. Each has an `id`, a `type` written
  `generic.subtype`, a friendly `name` shown everywhere, and a `facts` array.
- **Facts** live inside the node. Each records what was true, when, where it came
  from and who may see it. A new value supersedes the old one, which is kept with
  an end date. Never overwrite a fact.
- **Relations** are typed, directed links between two nodes, stored separately.

Something is a node if other things point to it or it has its own history.
Otherwise it is a fact on a node.

### Node types

| Generic | Subtypes | What it holds |
| --- | --- | --- |
| `bike` | `bike.road`, `bike.cargo`, `bike.electric` | Frame number, current condition of wearing parts |
| `customer` | `customer.owner` | Name and one contact method |
| `staff` | `staff.owner`, `staff.mechanic`, `staff.front_desk` | Role |
| `item` | `item.part`, `item.service` | Parts stocked, jobs sold |
| `supplier` | `supplier.distributor` | Delivery days, lead time |
| `event` | `event.repair`, `event.inspection`, `event.delivery` | What happened and what was recorded |
| `document` | `document.invoice`, `document.ticket`, `document.recall_notice` | Raw source, never edited |
| `device` | `device.bike_computer` | Where automatic readings come from |
| `task` | `task.order_part`, `task.call_customer` | Open loops to close |
| `insight` | `insight.flag` | What the app surfaces, traceable and dismissible |

### Events

A repair is one event with a status: `booked`, `in_progress`, `waiting_for_part`,
`done` or `collected`. Do not create a separate booking type.

| Event | Expected there |
| --- | --- |
| `event.repair` | Work done, minutes spent, odometer, chain wear, price charged |
| `event.inspection` | Odometer, chain wear, brake pad thickness |
| `event.delivery` | Parts, quantities and unit costs |

### The fact shape

| Field | Meaning |
| --- | --- |
| `kind` | Which fact this is, from the fact-kind registry |
| `value` | A number, string or small object |
| `valid_from`, `valid_to` | When it was true. `null` means still true. Usually omitted on event facts. |
| `recorded_at` | When it was entered |
| `source` | The id of the event, document or device it came from |
| `method` | `form`, `device`, `imported` or `extracted` |
| `sensitivity` | `operational`, `contact` or `financial` |
| `status` | `current`, `superseded`, `retracted`, or `proposed` for an extracted value nobody has confirmed |

### A sample bike

Chain wear is how far the chain has stretched, as a percentage. This shop replaces
chains at 0.5, because a worn chain ruins the more expensive cassette.

```json
{
  "id": "bike:blue-cargo",
  "type": "bike.cargo",
  "name": "Blue cargo bike",
  "facts": [
    { "kind": "chain_wear", "value": { "amount": 0.1, "unit": "%", "odometer_km": 4200 },
      "valid_from": "2026-04-11", "valid_to": "2026-09-19",
      "recorded_at": "2026-04-11T14:20Z", "source": "event:inspection-0307",
      "method": "form", "sensitivity": "operational", "status": "superseded" },
    { "kind": "chain_wear", "value": { "amount": 0.4, "unit": "%", "odometer_km": 5100 },
      "valid_from": "2026-09-19", "valid_to": null,
      "recorded_at": "2026-09-19T10:05Z", "source": "event:repair-0388",
      "method": "form", "sensitivity": "operational", "status": "current" },
    { "kind": "frame_number", "value": "SAMPLE-0042",
      "valid_from": "2026-04-11", "valid_to": null,
      "recorded_at": "2026-04-11T14:02Z", "source": "event:inspection-0307",
      "method": "form", "sensitivity": "operational", "status": "current" }
  ]
}
```

### A sample event

```json
{
  "id": "event:repair-0388",
  "type": "event.repair",
  "name": "Brake service, 19 Sep",
  "status": "done",
  "occurred_at": "2026-09-19T09:30Z",
  "facts": [
    { "kind": "odometer_km", "value": 5100,
      "recorded_at": "2026-09-19T09:34Z", "source": "device:bike-computer",
      "method": "device", "sensitivity": "operational", "status": "current" },
    { "kind": "minutes_spent", "value": 40,
      "recorded_at": "2026-09-19T10:12Z", "entered_by": "staff:jo",
      "method": "form", "sensitivity": "operational", "status": "current" },
    { "kind": "part_cost", "value": { "item": "part:brake-pads", "amount": 11.50 },
      "recorded_at": "2026-09-19T10:12Z", "source": "document:invoice-771",
      "method": "imported", "sensitivity": "financial", "status": "current" },
    { "kind": "customer_request", "value": "Squeals when stopping in the rain",
      "recorded_at": "2026-09-19T09:31Z", "source": "document:ticket-388",
      "method": "extracted", "sensitivity": "operational", "status": "proposed" }
  ]
}
```

Other sample nodes, described rather than shown: `customer:sample-rider` (owns the
bike), `staff:jo` (mechanic), `part:brake-pads`, `part:cargo-chain`,
`supplier:northside-parts`, `event:inspection-0307` (11 Apr), `document:invoice-771`
(brake pad invoice), `document:ticket-388` (scanned paper ticket),
`device:bike-computer` (where the odometer reading came from) and
`task:order-chain` (open).

### Relation types

| Relation | From → To | Notes |
| --- | --- | --- |
| `owned_by` | bike → customer | Time-ranged, so a sale keeps the bike's history |
| `performed_on` | repair, inspection → bike | |
| `performed_by` | repair, inspection → staff | |
| `used` | repair → part | `attributes`: quantity |
| `supplied_by` | part → supplier | Time-ranged |
| `documented_by` | event → document | |
| `affects` | recall notice → part | |
| `created` | event or insight → task | |
| `needs` | task → part | |
| `derived_from` | insight → bike, event or document | The evidence |

### Sample relations

```json
[
  { "type": "owned_by", "from": "bike:blue-cargo", "to": "customer:sample-rider",
    "valid_from": "2026-04-11", "valid_to": null },
  { "type": "performed_on", "from": "event:inspection-0307", "to": "bike:blue-cargo" },
  { "type": "performed_on", "from": "event:repair-0388", "to": "bike:blue-cargo" },
  { "type": "performed_by", "from": "event:repair-0388", "to": "staff:jo" },
  { "type": "used", "from": "event:repair-0388", "to": "part:brake-pads",
    "attributes": { "quantity": 2 } },
  { "type": "supplied_by", "from": "part:cargo-chain", "to": "supplier:northside-parts",
    "valid_from": "2025-02-01", "valid_to": null },
  { "type": "derived_from", "from": "insight:chain-wear", "to": "event:inspection-0307" },
  { "type": "derived_from", "from": "insight:chain-wear", "to": "event:repair-0388" },
  { "type": "created", "from": "insight:chain-wear", "to": "task:order-chain" },
  { "type": "needs", "from": "task:order-chain", "to": "part:cargo-chain" }
]
```

### The headline insight

```json
{
  "id": "insight:chain-wear",
  "type": "insight.flag",
  "name": "Blue cargo bike: chain wearing fast",
  "facts": [
    { "kind": "message",
      "value": "Chain wear went from 0.1% to 0.4% in 900 km. At that rate it reaches 0.5% in about 300 km. Replace it soon to save the cassette.",
      "recorded_at": "2026-09-19T10:06Z", "source": "event:repair-0388",
      "method": "imported", "sensitivity": "operational", "status": "current" }
  ]
}
```

It only exists because the April reading was kept when September's replaced it.

### Registries

Adding an event type or a fact kind should be a new row, not new code.

- **Fact kinds:** value shape, unit, plausible range, default sensitivity, who
  records it. Example: `chain_wear`, percent, 0 to 2, operational, mechanic.
- **Fact groups:** `wear_check` (odometer, chain wear, brake pad thickness) and
  `job` (work done, minutes spent, price charged).
- **Event types:** an inspection expects `wear_check`; a repair expects both.

Expected does not mean required. A missing value raises a flag and never blocks
saving.

### Storage

Postgres: a `nodes` table with a JSON `facts` column, an `edges` table, and the
three registry tables.

## Roles and what each may see

One repair can hold a wear reading, a customer's phone number and a part cost, so sensitivity is on
each fact, not on the node. Filter on the server, before data reaches the screen.

| Role | Operational | Contact | Financial |
| --- | --- | --- | --- |
| Owner | Read and write | Read and write | Read and write |
| Mechanic | Read and write | Hidden | Hidden |
| Front desk | Read | Read and write | Hidden |

Include a role switcher for the demo.

## Screens to build

1. **Morning brief.** Repairs due today, insights and open tasks. Tapping an
   insight opens its evidence.
2. **Bike.** Its timeline of events and its fact table, with superseded facts
   muted, not hidden.
3. **Log an event.** A form generated from the event type's expected facts.
4. **Tasks.** What is open, and what created it.

## Insights to compute

- **Chain wearing fast:** wear per kilometer between two readings puts the chain
  at 0.5% within 500 km.
- **Recall match:** a recalled part was used on a bike the shop has worked on.
- **Repeat repair:** the same job on the same bike twice within 90 days.
- **Stuck repair:** waiting for a part longer than the supplier's lead time.

## Sample data

Seed one fictional shop with about 20 bikes, 15 customers, 25 parts, two suppliers
and six months of events. Include the blue cargo bike above so the headline insight
appears on first load, plus one example of each other insight. Label it as sample data.

## What matters most

If time is short, build in this order: the data model and sample data, the bike
page, the chain-wear insight with its evidence, then the role switcher.

Out of scope: payments, online booking, accounting and more than one shop.
