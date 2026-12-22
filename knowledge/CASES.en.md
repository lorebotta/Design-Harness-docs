# The 18 before and after pairs in English

Original teaching examples with made-up data, not external professional work. The results concern the isolated defect, not overall beauty, and no professional has judged them independently. Pictures are in the [gallery](GALLERY.md); measurements are in each case file.

## Landing pages, brand and products

### Architecture: image-led composition

- **Observation:** The architectural subject is reduced to a thumbnail inside a card, and the title precedes it in a section that is too tall.
- **Assumed impact:** The scale and geometry of the project do not shape the experience.
- **Correction:** Make the drawing a large compositional field with a distinct block of text and a single action.
- **New test:** Check the area of the drawing and the position of the title; a real site needs a real image.

Desktop [before](fixtures/architecture/bad-1440.png) / [after](fixtures/architecture/good-1440.png) · Mobile [before](fixtures/architecture/bad-390.png) / [after](fixtures/architecture/good-390.png) · Source [before](fixtures/architecture/bad.html) / [after](fixtures/architecture/good.html) · [Measurements](fixtures/architecture/case.json)

### Developer tool: product proof

- **Observation:** The proof panel is broken into generic boxes and pushed below the CTA.
- **Assumed impact:** The visitor has to reconstruct the benefit from the text; the product looks like an abstract kit.
- **Correction:** Put the concrete use case beside the promise, avoiding containers that carry no information.
- **New test:** Find the diff fragment and the action in the first view; check the mobile order.

Desktop [before](fixtures/developer-proof/bad-1440.png) / [after](fixtures/developer-proof/good-1440.png) · Mobile [before](fixtures/developer-proof/bad-390.png) / [after](fixtures/developer-proof/good-390.png) · Source [before](fixtures/developer-proof/bad.html) / [after](fixtures/developer-proof/good.html) · [Measurements](fixtures/developer-proof/case.json)

### Research landing: explanatory visual

- **Observation:** The sequence of the method is presented as three independent cards, without an explicit relationship.
- **Assumed impact:** The dependency between measurement and estimate is not understood.
- **Correction:** Represent a real sequence with connectors and a reading order.
- **New test:** Read three steps in order, even without colour or movement.

Desktop [before](fixtures/science-method/bad-1440.png) / [after](fixtures/science-method/good-1440.png) · Mobile [before](fixtures/science-method/bad-390.png) / [after](fixtures/science-method/good-390.png) · Source [before](fixtures/science-method/bad.html) / [after](fixtures/science-method/good.html) · [Measurements](fixtures/science-method/case.json)

## Apps, dashboards and tools

### Developer workflow: contextual comments

- **Observation:** The comment lives in a box separate from the change, with a lot of space in between.
- **Assumed impact:** It costs more to associate the feedback with the line of code.
- **Correction:** Group the comment under the block concerned, keeping the textual reference to the line.
- **New test:** Measure the distance between block and note; check association and reading order.

Desktop [before](fixtures/diff-review/bad-1440.png) / [after](fixtures/diff-review/good-1440.png) · Mobile [before](fixtures/diff-review/bad-390.png) / [after](fixtures/diff-review/good-390.png) · Source [before](fixtures/diff-review/bad.html) / [after](fixtures/diff-review/good.html) · [Measurements](fixtures/diff-review/case.json)

### Photography schedule: find the next job

- **Observation:** The next job is placed after a KPI summary and does not lead the hierarchy.
- **Assumed impact:** A photographer may open the wrong client with the same name or lose the place.
- **Correction:** Show at once an ordered agenda with time, person, place and labelled action.
- **New test:** Measure the position of the first job; check that accessible names are distinct.

Desktop [before](fixtures/photo-agenda/bad-1440.png) / [after](fixtures/photo-agenda/good-1440.png) · Mobile [before](fixtures/photo-agenda/bad-390.png) / [after](fixtures/photo-agenda/good-390.png) · Source [before](fixtures/photo-agenda/bad.html) / [after](fixtures/photo-agenda/good.html) · [Measurements](fixtures/photo-agenda/case.json)

### Finance: compare transactions

- **Observation:** Transactions are spread over cards without a common axis for the amounts.
- **Assumed impact:** Equal amounts and different states are harder to compare.
- **Correction:** Use rows with columns for ID, counterparty, aligned amount and textual state.
- **New test:** Check the amount column and the comparison between A-018 and A-020; the table scrolls locally.

Desktop [before](fixtures/reconciliation/bad-1440.png) / [after](fixtures/reconciliation/good-1440.png) · Mobile [before](fixtures/reconciliation/bad-390.png) / [after](fixtures/reconciliation/good-390.png) · Source [before](fixtures/reconciliation/bad.html) / [after](fixtures/reconciliation/good.html) · [Measurements](fixtures/reconciliation/case.json)

## E-commerce

### Catalog: controls before results

- **Observation:** The filters appear after the grid of results.
- **Assumed impact:** The user scrolls the inventory before being able to narrow it.
- **Correction:** Place filter and sorting before the results and make the selection clear.
- **New test:** Check position and accessibility of the controls; these selects are demonstrative, not connected to the catalogue.

Desktop [before](fixtures/catalog-filters/bad-1440.png) / [after](fixtures/catalog-filters/good-1440.png) · Mobile [before](fixtures/catalog-filters/bad-390.png) / [after](fixtures/catalog-filters/good-390.png) · Source [before](fixtures/catalog-filters/bad.html) / [after](fixtures/catalog-filters/good.html) · [Measurements](fixtures/catalog-filters/case.json)

### Checkout: total before proceeding

- **Observation:** The full summary appears after a block of space that follows the button.
- **Assumed impact:** The cost might not be visible at the moment of the decision.
- **Correction:** Place the summary beside the fields on desktop and before the CTA in the mobile flow.
- **New test:** Measure the position of the total relative to the CTA on mobile; no real payment.

Desktop [before](fixtures/checkout-total/bad-1440.png) / [after](fixtures/checkout-total/good-1440.png) · Mobile [before](fixtures/checkout-total/bad-390.png) / [after](fixtures/checkout-total/good-390.png) · Source [before](fixtures/checkout-total/bad.html) / [after](fixtures/checkout-total/good.html) · [Measurements](fixtures/checkout-total/case.json)

### Product page: keep buying information together

- **Observation:** The variant and the CTA are far from price and availability.
- **Assumed impact:** The user has to put the information back together before deciding.
- **Correction:** Bring price, choice, stock, delivery and purchase into the same block, near the visual.
- **New test:** Check the distance of the price from the CTA and radio selection by keyboard; data and image are illustrative.

Desktop [before](fixtures/product-variant/bad-1440.png) / [after](fixtures/product-variant/good-1440.png) · Mobile [before](fixtures/product-variant/bad-390.png) / [after](fixtures/product-variant/good-390.png) · Source [before](fixtures/product-variant/bad.html) / [after](fixtures/product-variant/good.html) · [Measurements](fixtures/product-variant/case.json)

## Services, booking and flows

### Form: recover from validation error

- **Observation:** The error is isolated in a generic message and does not identify the field.
- **Assumed impact:** The user has to guess what to correct.
- **Correction:** Link summary and local message to the field and preserve the name entered.
- **New test:** Check the link to the field, aria-describedby and that the already valid value is still there.

Desktop [before](fixtures/form-error/bad-1440.png) / [after](fixtures/form-error/good-1440.png) · Mobile [before](fixtures/form-error/bad-390.png) / [after](fixtures/form-error/good-390.png) · Source [before](fixtures/form-error/bad.html) / [after](fixtures/form-error/good.html) · [Measurements](fixtures/form-error/case.json)

### Hospitality: access to booking

- **Observation:** The search form is very far from the presentation of the place.
- **Assumed impact:** Whoever arrives intending to book has to scroll before checking availability.
- **Correction:** Tie image and description to the place and keep dates, guests and search near the first action.
- **New test:** Check that search is visible on desktop and the mobile order; the search is a prototype, not real availability.

Desktop [before](fixtures/hotel-booking/bad-1440.png) / [after](fixtures/hotel-booking/good-1440.png) · Mobile [before](fixtures/hotel-booking/bad-390.png) / [after](fixtures/hotel-booking/good-390.png) · Source [before](fixtures/hotel-booking/bad.html) / [after](fixtures/hotel-booking/good.html) · [Measurements](fixtures/hotel-booking/case.json)

### Service: meaningful progress

- **Observation:** The progress number is the only indicator and the steps show no textual state.
- **Assumed impact:** A person resuming the case does not know what is missing.
- **Correction:** Show each task with state, dependency and useful next step.
- **New test:** Find the missing task without relying on colour; check the textual state.

Desktop [before](fixtures/task-progress/bad-1440.png) / [after](fixtures/task-progress/good-1440.png) · Mobile [before](fixtures/task-progress/bad-390.png) / [after](fixtures/task-progress/good-390.png) · Source [before](fixtures/task-progress/bad.html) / [after](fixtures/task-progress/good.html) · [Measurements](fixtures/task-progress/case.json)

## Portfolio, culture and publishing

### Gallery: let the work lead

- **Observation:** The works have small identical boxes and little space compared with their containers.
- **Assumed impact:** The visitor perceives a catalogue of cards rather than the relationship between works.
- **Correction:** Use a sequence with a large first work and secondary images, accompanied by captions.
- **New test:** Measure the width of the first work; check that the captions stay readable.

Desktop [before](fixtures/art-gallery/bad-1440.png) / [after](fixtures/art-gallery/good-1440.png) · Mobile [before](fixtures/art-gallery/bad-390.png) / [after](fixtures/art-gallery/good-390.png) · Source [before](fixtures/art-gallery/bad.html) / [after](fixtures/art-gallery/good.html) · [Measurements](fixtures/art-gallery/case.json)

### Editorial: reading measure

- **Observation:** The body text extends across almost the whole available width.
- **Assumed impact:** Long lines make it harder to return to the start of the next one.
- **Correction:** Limit the text to a reading measure, keeping visual and title in distinct proportions.
- **New test:** Compare the width of the block at 1440 px; check there is no overflow at 390 px.

Desktop [before](fixtures/article-measure/bad-1440.png) / [after](fixtures/article-measure/good-1440.png) · Mobile [before](fixtures/article-measure/bad-390.png) / [after](fixtures/article-measure/good-390.png) · Source [before](fixtures/article-measure/bad.html) / [after](fixtures/article-measure/good.html) · [Measurements](fixtures/article-measure/case.json)

### Event: information before atmosphere

- **Observation:** The programme is placed below a large graphic field that carries no information.
- **Assumed impact:** Times and rooms cannot be reached immediately.
- **Correction:** Let graphic identity and time order live together, with a readable programme near the title.
- **New test:** Measure the position of the first event; check that times and places do not depend on the visual.

Desktop [before](fixtures/event-programme/bad-1440.png) / [after](fixtures/event-programme/good-1440.png) · Mobile [before](fixtures/event-programme/bad-390.png) / [after](fixtures/event-programme/good-390.png) · Source [before](fixtures/event-programme/bad.html) / [after](fixtures/event-programme/good.html) · [Measurements](fixtures/event-programme/case.json)

## Redesign, accessibility and states

### Dialog: retain focus and explicit actions

- **Observation:** The box simulates a visual modal but leaves focus and outside controls active.
- **Assumed impact:** A person using the keyboard can interact with the page underneath.
- **Correction:** Use a native dialog with showModal, an accessible name, closing and return of focus.
- **New test:** Open with the keyboard, check inner focus, Escape and return to the initial button.

Desktop [before](fixtures/dialog-focus/bad-1440.png) / [after](fixtures/dialog-focus/good-1440.png) · Mobile [before](fixtures/dialog-focus/bad-390.png) / [after](fixtures/dialog-focus/good-390.png) · Source [before](fixtures/dialog-focus/bad.html) / [after](fixtures/dialog-focus/good.html) · [Measurements](fixtures/dialog-focus/case.json)

### Empty state: recover a filtered list

- **Observation:** The empty message does not distinguish an absence of projects from a filter without results.
- **Assumed impact:** The user may think the data is lost.
- **Correction:** Show the active filter, the cause and a specific action to recover the data.
- **New test:** Press Clear filter in the corrected fixture and check that the record reappears.

Desktop [before](fixtures/empty-recovery/bad-1440.png) / [after](fixtures/empty-recovery/good-1440.png) · Mobile [before](fixtures/empty-recovery/bad-390.png) / [after](fixtures/empty-recovery/good-390.png) · Source [before](fixtures/empty-recovery/bad.html) / [after](fixtures/empty-recovery/good.html) · [Measurements](fixtures/empty-recovery/case.json)

### Responsive: long labels without clipping

- **Observation:** One row has a fixed minimum width and pushes the whole page beyond the mobile viewport.
- **Assumed impact:** Text and action require unnecessary horizontal scrolling.
- **Correction:** Allow wrapping and stacking, preserving content and action.
- **New test:** Check document.scrollWidth ≤ innerWidth at 320/390 px for the corrected variant.

Desktop [before](fixtures/mobile-reflow/bad-1440.png) / [after](fixtures/mobile-reflow/good-1440.png) · Mobile [before](fixtures/mobile-reflow/bad-390.png) / [after](fixtures/mobile-reflow/good-390.png) · Source [before](fixtures/mobile-reflow/bad.html) / [after](fixtures/mobile-reflow/good.html) · [Measurements](fixtures/mobile-reflow/case.json)
