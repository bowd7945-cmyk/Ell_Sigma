# Ell_Sigma WhatsApp Bot v27.0

Watermark: **Create by Ell_Sigma | v27.0**

Node.js WhatsApp group bot powered by Baileys.

## Included in this initial build
- `.menu` and group command routing.
- Game session creation with `.game [name]`.
- Required `Mengerti [Username]` registration, alphabetic username validation, duplicate-name prevention, and a four-player minimum.
- Native WhatsApp poll generation using registered player usernames.
- Game session persistence in `data/`.
- Automatic image-to-static-WebP sticker conversion.
- Video-to-animated-WebP sticker conversion plus separate MP3 voice-note output.
- Media input size cap of 15 MB.
- Five-second cooldown for call invitation command.
- `.callgroup` mentions all group members and invites them to start a WhatsApp call.

## Known limitations — read before production use
- Poll creation works, but automatic poll vote aggregation and player elimination are **not implemented yet**. The bot explicitly tells the group that the host must verify poll results. Eliminated-player storage exists but is not yet connected to an automated vote tally.
- Baileys does not expose a supported public API to start WhatsApp group VoIP calls or create group call links. `.callgroup` is an invitation/mention only.
- WhatsApp stickers cannot contain playable audio. Video audio is sent separately as a voice note.
- Animated WebP conversion is clipped to six seconds. WhatsApp client compatibility may vary.
- Test in a separate group before real use. This is an initial working scaffold, not a production-certified game platform.

## Requirements
- Node.js 20+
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
| `.gamestart` | Start the poll (session creator only) |
| `.gamestatus` | Show session status |
| `.gameend` | End the session (session creator only) |
| `.callgroup` / `.call` | Mention members with a call invitation |

Create by Ell_Sigma | v27.0
