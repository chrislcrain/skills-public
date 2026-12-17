# The pattern: fixed parts and a two-domain comparison

## Three building blocks

- **Nodes** are things with identity. Each has an `id`, a `type` written
  `generic.subtype`, a friendly `name` and a `facts` array.
- **Facts** live inside the node, as an array of objects. Each records what was
  true, when, where it came from and who may see it. Facts are append-only: a new
  value supersedes the old one, which stays with an end date.
- **Relations** are typed, directed links between two nodes, stored separately.
  They may carry a time range, a source and a small `attributes` object.

## The fact shape (use unchanged)

| Field | Meaning |
| --- | --- |
| `kind` | Which fact this is, from the fact-kind registry |
| `value` | A number, string or small object, in the shape the registry defines |
| `valid_from`, `valid_to` | When it was true in the world. `null` means still true. Usually omitted on event facts, which share the event's date. |
| `recorded_at` | When it was entered. "What changed since last time" reads this. |
| `source` | The id of the node it came from: a document, an event or a device |
| `method` | `form`, `device`, `imported` or `extracted` |
| `sensitivity` | One of the domain's sensitivity classes |
| `status` | `current`, `superseded`, `retracted`, or `proposed` for a value extracted from text that a person has not confirmed |

Why two time fields: `valid_from`/`valid_to` describe the world, `recorded_at`
describes when the business learned it. A price that changed last month but was
entered today needs both.

Why `method` and `proposed`: typed and device values can be trusted on arrival;
values a model extracted from free text should wait for a person to confirm.
Structured values should come through forms or devices, never extraction.

## A relation

```json
{ "type": "takes", "from": "patient:ana-ruiz", "to": "medication:lisinopril",
  "valid_from": "2026-11-02", "valid_to": null, "source": "encounter:118",
  "sensitivity": "clinical", "attributes": { "dose": "10 mg" } }
```

## The generic type kit

Start here and specialise. Rename a generic type when the domain has a better
word, and leave out the ones the idea does not need.

| Generic | Role in the model | Medical practice | Bike repair shop |
| --- | --- | --- | --- |
| client / anchor | Whose history the app is about | `client.patient` | `bike.road`, `bike.cargo`, `bike.electric` |
| business / organization | Places and companies | `organization.practice`, `.payer` | `business.shop`, `supplier.distributor` |
| person / staff | Who is involved or does the work | `professional.clinician`, `staff.front_office` | `customer.owner`, `staff.mechanic`, `staff.front_desk` |
| item / concern | Shared things many nodes link to | `concern.condition`, `concern.medication` | `item.part`, `item.service` |
| event / encounter | Moments when information is recorded | `encounter.preventive`, `.acute`, `.message` | `event.repair`, `.inspection`, `.delivery` |
| document | Raw source material, never edited | `document.visit_note`, `.intake_form` | `document.invoice`, `.recall_notice` |
| task | Open loops to close | `task.follow_up`, `task.referral` | `task.order_part`, `task.call_customer` |
| equipment / device | Things that produce or hold readings | `device.bp_cuff` | `equipment.repair_stand`, `equipment.torque_wrench` |
| insight | What the app surfaces, stored and traceable | `insight.flag` | `insight.flag` |

## Sensitivity classes and roles, by example

| Domain | Classes | Typical roles |
| --- | --- | --- |
| Medical practice | clinical, administrative, billing | clinician, clinical staff, front office |
| Bike repair shop | operational, contact, financial | owner, mechanic, front desk |
| Law firm | privileged, administrative, billing | attorney, paralegal, reception |

## The same engine in two vocabularies

| Idea | Medical practice | Bike repair shop |
| --- | --- | --- |
| Anchor | Patient | Bike |
| Timeline | Visits, calls, messages | Repairs, inspections, deliveries |
| Raw source | Visit note | Supplier invoice, recall notice |
| Durable fact that gets superseded | Phone number, medication | Chain wear, part cost |
| Reading taken at an event | Blood pressure | Brake pad thickness |
| Headline insight | Blood pressure rising across visits | Chain wearing faster than it should |
| Role firewall | Front office cannot see clinical facts | Mechanics cannot see contact details |
| Daily brief | Pre-visit brief for the doctor | Morning brief for the shop |

## Rules that keep the model honest

- Node or fact: a node if other things point to it or it has its own history.
- Sensitivity on the fact, not the node.
- Never overwrite: supersede, and keep the old value.
- Every fact has a source wherever one exists.
- Insights are stored nodes with `derived_from` relations, so each claim can be
  traced, dismissed or acted on.
- Expected, not required: a missing expected value raises a flag, never a block.
- Plausible ranges catch typos at entry; an abnormal but plausible value is valid
  data and may raise an insight.
- Storage can be simple: a nodes table with a JSON `facts` column, an edges
  table, and the three registry tables.
