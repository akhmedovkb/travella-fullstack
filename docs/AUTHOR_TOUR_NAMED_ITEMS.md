# Independent NET positions within a tour day

The existing manual NET editor supports additional named positions in all generated categories: hotels, transport, guides, admissions, meals, photography/video, activities, excursions/events and other selected services. The same position list is used for supplier sourcing.

Open an existing position to name it and enter its quote, or choose **Add position** beneath it for another independent service in the same day/scope. Every saved position has its own name, daytime/evening period, supplier, group/per-person NET, validity and conditions. Repeated services are summed. Different supplier offers entered against the same position remain competing alternatives; selecting one does not count both.

Existing generated keys and stored quotations remain intact. Named positions are stored in the additive `author_tour_projects.component_items` JSONB column. Extra positions have stable UUID-based keys and inherit their parent service category, programme day, city, dates and supplier matching requirements. Renaming does not change their key. Ordinary editor saves preserve the stored definitions.

Removing an additional position removes it from the current plan and cost calculation while retaining its historical supplier records as obsolete, unselected and excluded. Revision and ownership checks protect writes. Package/component pricing guards remain in effect.

Verification: all-category plan expansion with stable keys in RU/EN/UZ; real HTTP quote/alternative/edit/remove lifecycle; 14-guest arithmetic and isolation; manual NET/project/sales/supplier-plan regressions; actual Marketplace editor browser test adding Humayun’s Tomb, Sunder Nursery, lunch and dinner, followed by a reload and desktop/mobile checks. Browser fixtures use an isolated database, not live customer quotations.

## Positions awaiting a price

Save without NET requires only the position name and period. Optional supplier/notes are saved privately in the component definition. It creates no quotation, no zero price, and no supplier confirmation. Saved rows show Awaiting NET and reopen with a blank price. Expected unpriced components keep component pricing incomplete; existing costs remain unchanged. Later Save NET attaches a validated quotation to the same stable position key. Saving a placeholder over an already priced position is rejected.
