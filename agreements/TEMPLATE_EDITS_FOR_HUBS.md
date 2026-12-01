# One agreement for all hubs - edits to your two Google Docs templates

The agreement stays between the company and StartupTN Head Office, Chennai. Only the place of the
co-working space changes. Make these edits ONCE in the two template Google Docs (Edit -> Find and replace,
tick "Match case"). For Chennai the generated agreement reads exactly as before.

Do NOT change: the Lessor's registered office ("No. 327, 10th Floor, CMRL ... Nandanam, Chennai - 600 035"),
"made at Chennai", the Chennai jurisdiction clause, and the Schedule C tables.

## Sub-Lease template (long)
| # | Find | Replace with |
|---|------|--------------|
| 1 | the whole text after "WHEREAS" in the FIRST recital ("the Lessor is in physical possession of 22,700 sq. ft. ... on a sub-lease basis.") | {{RECITAL_POSSESSION}}   (keep the word WHEREAS, and the full stop is already inside the value) |
| 2 | at 10th Floor, CMRL Head Office Building, Nandanam, Chennai on sub-lease basis | at {{PREMISES}} on sub-lease basis |
| 3 | on the 10th Floor, CMRL Head Office Building, Nandanam, Chennai, as described | at {{PREMISES}}, as described |
| 4 | The whole of the 10th Floor, including | The whole of {{PREMISES_REF}}, including |
| 5 | inside the CMRL premises | inside the {{BUILDING_AUTH}} premises |
| 6 | Location: 10th Floor, CMRL Head Office Building, Nandanam, Chennai – 600 035. | Location: {{PREMISES}}. |
| 7 | parking regulations of the CMRL premises | parking regulations of the {{BUILDING_AUTH}} premises |
| 8 | LESSOR and CMRL authorities | LESSOR and {{BUILDING_AUTH}} authorities |
| 9 | CMRL building regulations | {{BUILDING_AUTH}} building regulations |
| 10 | Schedule B table, row "Location": the cell that says Chennai | {{HUB}}  (this one cell only, not the Schedule C tables) |

## Short-Term template
| # | Find | Replace with |
|---|------|--------------|
| 1 | at the 10th Floor, CMRL Metro-S Building, Nandanam, Chennai – 600 035, for business | at {{PREMISES}}, for business |
| 2 | security and entry procedures of CMRL | security and entry procedures of {{BUILDING_AUTH}} |
| 3 | issued by StartupTN and CMRL | issued by StartupTN and {{BUILDING_AUTH}}   (appears twice: clauses 6(f) and 10) |
| 4 | StartupTN / CMRL premises address | StartupTN / {{BUILDING_AUTH}} premises address |
| 5 | arrangement between StartupTN and CMRL | arrangement between StartupTN and {{BUILDING_AUTH}} |

## Then
- No new template files or Script Properties are needed. The templates keep their same Google Doc IDs.
- The Issue-agreement box now has "Premises address" and "Building owner / authority". Chennai is pre-filled.
  Every hub's address and building owner are pre-filled (Thoothukudi's building owner is blank: type it once, or set it in HUB_INFO).
- Rent per seat is set per hub in HUB_INFO (Chennai 5,000; Coimbatore 4,500; other hubs 3,000, excl. GST).
- Schedule C already says Villupuram, so no change is needed there.
