# Ell_Sigma WhatsApp Bot v27.0

Watermark: **Create by Ell_Sigma | v27.0**

Node.js WhatsApp group bot powered by Baileys.

## Included in this initial build
- `.menu` and group command routing.
- Game session creation with `.game [name]`.
- Required `Mengerti [Username]` registration, alphabetic username validation, duplicate-name prevention, and a four-player minimum.
- Native WhatsApp poll generation using registered player usernames.
- Poll vote decryption/aggregation through Baileys `messages.update` and the original poll message store.
- Automatic 60-second voting window, vote tally, highest-vote elimination, tie handling (no elimination), and exclusion of eliminated players from later rounds.
- Poll state and deadline persistence so an active round can resume its countdown after a bot restart.
- Game session persistence in `data/`.
- Automatic image-to-static-WebP sticker conversion.
- Video-to-native WhatsApp sound-sticker conversion: one animated WebP sticker with the video's original audio attached (audio is played by tapping the sound icon). Video duration is clipped to thirty seconds.
- Media input size cap of 15 MB.
- Five-second cooldown for call invitation command.
- `.callgroup` mentions all group members and invites them to start a WhatsApp call.

## Known limitations — read before production use
- Poll aggregation depends on WhatsApp/Baileys successfully delivering decrypted `messages.update` poll events. Test voting with several real group accounts before relying on the result. If WhatsApp does not deliver a decrypted update, that vote cannot be counted by the bot.
- Baileys does not expose a supported public API to start WhatsApp group VoIP calls or create group call links. `.callgroup` is an invitation/mention only.
- Sound stickers use WhatsApp's newer audio-sticker message format and community-maintained Baileys protobuf support. The wire format is reverse-engineered and may change; test on recipient Android and iOS versions before relying on it.
- The animated WebP is capped at approximately 950 KB and clipped to thirty seconds. Audio is encoded as Ogg Opus. Baileys documentation currently warns that sound stickers may not be accepted for bot senders, so this custom relay implementation is experimental and must be tested with real recipient devices.
- Test in a separate group before real use. This is an initial working scaffold, not a production-certified game platform.

## Requirements
- Node.js 20.9+
- npm
- Internet connection and a WhatsApp account for device linking

## Run
```bash
npm install
npm start
```

Scan the terminal QR using WhatsApp > Linked devices. Keep `auth_info/` persistent and private. Never publish its contents.

## Commands
| Command | Description |
|---|---|
| `.menu` | Show the menu |
| `.game [name]` | Create a game session |
| `Mengerti [Username]` | Register and confirm |
| `.gamestart` | Start a 60-second poll (session creator only); next round can start after the previous round closes |
| `.gamestatus` | Show session status |
| `.gameend` | End the session (session creator only) |
| `.callgroup` / `.call` | Mention members with a call invitation |

Create by Ell_Sigma | v27.0
