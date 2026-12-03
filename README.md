# League of Peas

A portrait, touch-first 1v1 card battler about violent peas. Two phones play in the browser. The guest joins by scanning a QR code. There is no game server: the page is static. Moves go over WebRTC when a data channel opens within 5 seconds, and otherwise over a public MQTT WebSocket (HiveMQ, then EMQX).

**Play:** https://spectrallogic.github.io/LeagueOfPeas/

That address goes live after this branch is merged to `main` and GitHub Pages (source: GitHub Actions) has finished its first deploy.

## Play

1. Open the site in Chrome on an Android phone. Portrait works best. The first tap turns the sound on.
2. **Battle CPU** for a match against the AI. **Deck** swaps peas (tap a card to cycle 0, 1, or 2 copies; you need exactly 8).
3. **Create Match** shows a room code, a QR code, and a share link. The other phone scans the code, opens the link, or types the five characters (the dash is optional). Leave the host phone on that screen.
4. Drag a card onto your half of the garden. Elixir refills a bit quicker than a picnic. A hand of four cycles. Drop a card near an identical pea and it merges for half the elixir. The deck has 22 peas. Pick a face on the title screen. The rival in the corner will comment, and gets louder music in the last minute.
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

## Progress

A match pays 15 XP, a win adds 25, and each tower you take adds 5. Every 40 XP unlocks two cards. The eight starters are always available. Progress is stored in the browser and copied into IndexedDB, so one of the two can restore the other. **Export** on the deck screen copies a `PEA1-` code. **Import** pastes it back after a cleared browser. There is no account server.

## Sprites

Painted strips live in `public/sprites/` and are listed in `manifest.json` (`file`, `frame_w`, `frame_h`, `frames`). Unit strips are idle, walk, walk, attack. Spell strips are fall, pre-impact, impact, linger. Card portraits are the hand, the next card, and the deck. High-DPR phones load the `@2x` files. Team 0 is red and team 1 is blue: the peas themselves are one color, and a ring under their feet shows the side. The princess tower art already includes its archer, so that strip is not drawn again. A missing file keeps the drawn sprite. The page preloads the pack and shows a bar before the title.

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

WebRTC is tried first (PeerJS at `0.peerjs.com`, Google STUN, and Open Relay TURN on 80/443). On the same Wi-Fi that still timed out: the broker had accepted the room (a wrong code fails in a second with "That room is not open"), and the data channel never opened. Chrome advertises mDNS `.local` candidates, so client isolation or a broken mDNS path plus a dead TURN allocation leaves no route. The public Open Relay host `openrelay.metered.ca` now resolves to `192.0.2.1`, and the static-auth TURN endpoint does not hand out a relay candidate from this network.

If the data channel is not open after 5 seconds, both phones send the same lockstep messages on `leagueofpeas/<room>` through `wss://broker.hivemq.com:8884/mqtt` (fallback `wss://broker.emqx.io:8084/mqtt`). The first message locks the pipe so a late WebRTC channel cannot double-apply inputs. The host and join screens show a line like `relay hivemq · host yes · webrtc timed out`: the transport in use, whether PeerJS registered the host, and the last error. A dropped relay still shows a disconnect panel. The rematch button starts another round on the same call.

Both phones run the same deterministic simulation. Commands are applied a few ticks later so neither side has a host advantage, and the host sends a snapshot if the two gardens drift.
