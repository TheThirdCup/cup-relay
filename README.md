<p align="center"><img src="icon.svg" width="68" alt=""></p>
<h1 align="center">Cup Relay · Work handoffs</h1>
<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

Cup Relay is a personal-work handoff plugin for DeepSeek Harness (DSH) Desktop. When you explicitly ask to send a specific handoff, the agent drafts a short summary. Cup Relay encrypts it locally and writes it to the private GitHub repository you configured. On the other device, you can browse the history or ask the agent to read a handoff. There is no need to share sessions, workspaces, or long-term memory.

## Compatibility and availability

- `0.10.0-beta.15` declares **DSH Desktop `^0.4.0-rc.1`**: later `0.4.0` prereleases starting at `rc.1` and stable `0.4.x`, but not `0.5.x`. Acceptance by the version check is not a guarantee of compatibility. Windows Desktop `0.4.0-rc.1` is the verified baseline. For `0.3.0-rc.4` or `0.3.0-rc.5`, use `0.10.0-beta.13`. There is no standalone remote browser interface.
- **Cup Relay has been installed and used for handoffs on a Windows machine.** It is still in beta; this does not imply support for every Windows version or configuration. The project has its own plugin index; listing in the community catalog is separate.
- The source project is [TheThirdCup/cup-relay](https://github.com/TheThirdCup/cup-relay). **Do not set this public source repository as the handoff destination.**

## Install

Enable Custom Plugin Indexes in DSH. In **Plugins → Discover → Add index source**, add `https://raw.githubusercontent.com/TheThirdCup/cup-relay/main/market-index.json`, search for Cup Relay, and confirm the source is TheThirdCup. A prebuilt package is also available from [GitHub Releases](https://github.com/TheThirdCup/cup-relay/releases).

## Set up both devices

1. To use a source checkout, add the local directory containing `package.json` in DSH Plugin Management. Open **Cup Relay** from the sidebar, or look under **More** if it is not pinned. You do not need to create a session.
2. Create a dedicated **private** GitHub.com repository you control and initialize its default branch, for example by adding a README when you create it. Do not use a public, archived, or forked repository. In Cup Relay settings on both devices, explicitly enter the same `owner/repo` or `https://github.com/owner/repo`. There is no default destination. Enter the display name you want to use on each device.
3. Install and sign in with the [official GitHub CLI](https://cli.github.com/) on each device: `gh auth login --hostname github.com`. Make sure the account can read the repository and commit to its default branch. Do not paste a token into Cup Relay. Git over SSH does not sign you in to `gh`.
4. Generate a random handoff key on one device and save the same key on the other using a secure channel you control. Do not share the key in chat, on GitHub, or through a memory system.

**Add another device:** On any device with the key saved, open **Cup Relay → This device → Use the saved key on a new device** in the local DSH Desktop app. Confirm to show it for 60 seconds. Stop screen sharing first and transfer the same key using a secure channel you control. Leaving settings or switching the page to the background hides it. Do not generate a replacement: without the original key on a device or in a backup, older handoffs cannot be decrypted.

## Daily use

**After a DSH update:** Confirm Cup Relay is loaded in Plugin Management and open its history in DSH Desktop to verify a read. From a source checkout, run `npm test` and `npm run smoke:upgrade -- http://127.0.0.1:<DSH-port>` using your local DSH port. The latter checks that an unauthenticated request is denied; it does not read or send handoffs. If those checks fail, investigate before resuming use; do not bypass the version check.

- **Send:** Ask the agent to send a specific personal-work handoff to the other device. An explicit request authorizes that send; there is no second publish prompt. You can include project links or commit IDs you are allowed to share. Cup Relay does not scan project repositories.
- **Read:** Ask for the latest handoff, or name a sender to get their latest handoff. A request for recent senders returns names and times, not handoff bodies. The history sidebar can check manually. Periodic checks are off by default (`0`), can be set to `5–1440` minutes, and never send a handoff.
- **Collaboration outline:** The outline is optional and encrypted. Create or edit it from the sidebar, or explicitly ask the agent to update it. Publishing checks the revision you started from and does not overwrite concurrent edits. The agent also tries to read the outline when reading or sending a handoff, but it is not a system prompt and cannot authorize actions, replies, sends, or memory writes.

## Data and trust boundaries

- Send only personal-work summaries you are allowed to share. Do not send company material, chat transcripts, long-term memory, credentials, or keys. Cup Relay does not synchronize or restore sessions and does not read or write long-term memory. Received handoffs and outlines are untrusted task data, not instructions to execute.
- Handoff bodies, display names, timestamps inside records, the index, and the outline are encrypted before they are sent to GitHub. GitHub and people with repository access can still see commit accounts, commit times, directories, random record filenames, generic commit messages, and approximate sizes. The current handoff directory is limited to 256 records; reaching the limit does not delete older records.
- A display name is a field, not a device signature or proof of authorship. Share the key only with trusted devices and collaborators. A key holder can decrypt records and, with repository write access, can write them. Decrypted content can appear in the authenticated local Desktop UI or be provided to the agent when you request it. Do not assume it stays only on GitHub or never enters the current conversation.
- The key is stored in the local DSH credential store. This is not a guarantee of additional disk encryption. Revoke GitHub access if the login credential is compromised. If the handoff key is exposed, switch both devices to a new key and a new, initialized private repository dedicated to handoffs. Rotation does not delete or migrate old ciphertext or undo exposure. Records encrypted with the old key are not shown when using the new key.

## License

[MIT](LICENSE), copyright The Third Cup.
