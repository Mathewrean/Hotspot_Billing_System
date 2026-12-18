# FastNet appearance

- **Light (Lake Blue):** cool light canvas, white cards, royal blue actions and teal secondary accents.
- **Dark (Graphite Amber):** solid graphite surfaces, warm text, amber actions and cyan secondary accents. Green remains reserved for a healthy or successful state.
- **System:** follows the browser's preferred color scheme until a person chooses Light or Dark. One locally saved preference is shared by the payment portal and admin UI.

The selector is available in the portal and admin headers, and on both sign-in pages. The styles do not change prices, payment verification, session rules, network readings or permissions.

## Verify before deployment

1. Run `npm run build` in `frontend/`.
2. At mobile and desktop widths, select System, Light and Dark in the portal and confirm the chosen preference persists after reload.
3. Select a different package with a test account without submitting a real payment.
4. With a test network fixture, verify the network map and Reset view, and check that only the counter table scrolls horizontally on small screens.
