# League of Peas

A portrait, touch-first 1v1 card battler about violent peas. Two phones play in the browser. The guest joins by scanning a QR code. There is no game server: the page is static, and the match is a WebRTC call brokered by the public [PeerJS](https://peerjs.com/) cloud.

**Play:** https://spectrallogic.github.io/LeagueOfPeas/

That address goes live after this branch is merged to `main` and GitHub Pages (source: GitHub Actions) has finished its first deploy.

## Play

1. Open the site in Chrome on an Android phone. Portrait works best. The first tap turns the sound on.
2. **Battle CPU** for a match against the AI. **Deck** swaps peas (tap a card to cycle 0, 1, or 2 copies; you need exactly 8).
3. **Create Match** shows a room code, a QR code, and a share link. The other phone scans the code or opens the link. Same Wi-Fi is the reliable way.
4. Drag a card onto your half of the garden. Elixir refills on its own. A hand of four cycles.
5. Drop a unit card onto an identical friendly pea, or stack two copies in hand, to merge a stronger tier-2 pea.
6. Destroy more towers than the other garden, or the king. Regulation is three minutes. A tie goes to sudden-death overtime with faster elixir.

### The peas

| Card | Cost | What it does |
| --- | --- | --- |
| Pea Soldier | 2 | Cheap spear. Bring two if you want a hand-merge. |
| Pea Archer | 3 | Shoots pods. Lunch for a Hop Knight. |
| Podlings | 3 | Three small peas. They chew tanks and rooks. Meteor deletes them. |
| Hop Knight | 4 | Chess knight. Hops in an L over the crowd. |
| Rook Roller | 5 | Chess rook. Charges straight down a lane and will not turn. |
| Bishop Pea | 4 | Chess bishop. Slides on diagonals and switches lanes. |
| Stretchbeard | 5 | Noodle-armed pirate. Slaps from far away and yoinks a target closer. |
| Triblade Sprout | 4 | Three swords, one pea, very little health. |
| Game Shop Clerk | 4 | Throws discount game cases and stuns with "PRE-ORDER?!" |
| Fart Meteor | 4 | A circle, a short wait, then a boom. Walk out. It hits your peas too. |
| Royal Pod | 6 | Slow buttered tank. |

Towers have archers that shoot by themselves. The king tower wakes up when a side tower falls, when it is hit, or when a pea gets close.

## Sound

Farts, a wobbly synthesized announcer ("Match start", "Tower down", "Overtime", "Victory"), and a short looping chiptune are generated in the browser with WebAudio. Nothing here is a recording of anyone else's work. The **SFX** button mutes the lot.

## Hosting

```bash
npm install
npm test
npm run dev
```

Production build:

```bash
VITE_BASE=/LeagueOfPeas/ npm run build
```

`.github/workflows/pages.yml` builds that and deploys with GitHub Actions. The first run turns Pages on (`enablement: true`) and publishes to the URL above. If that step is refused, open **Settings → Pages** and set **Source** to **GitHub Actions**, then re-run the workflow.

## Multiplayer limits

Peers use PeerJS (`0.peerjs.com`) plus Google and Cloudflare STUN. There is no TURN relay. Phones on the same Wi-Fi almost always connect. Some mobile networks and strict NATs never open a peer-to-peer path; the game says so instead of hanging forever. A dropped call shows a disconnect panel. The rematch button starts another round on the same call.

Both phones run the same deterministic simulation. Commands are applied a few ticks later so neither side has a host advantage, and the host sends a snapshot if the two gardens drift.
