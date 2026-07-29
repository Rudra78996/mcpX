# Chrome Web Store Publishing Checklist

## Source and compatibility

- [ ] The intended server and extension versions are documented as compatible.
- [ ] Protocol compatibility is unchanged or migration notes are written.
- [ ] The exact release commit passes `npm run check`.
- [ ] The exact release commit passes `npm run test:chrome`.
- [ ] Upgrade behavior from the currently published extension is tested.

## Extension artifact

```bash
npm ci
npm run build --workspace @mcpx/extension
```

- [ ] Load `extension/dist` in a fresh Chrome profile.
- [ ] Exercise every tool group from the root README through MCP Inspector.
- [ ] Package only the contents of `extension/dist`.
- [ ] Confirm the ZIP contains manifest, popup, styles, icons, background
  bundle, and page-agent bundle.
- [ ] Confirm the ZIP excludes source files, `.private`, `.env`, logs,
  `node_modules`, test fixtures, and browser profiles.

## Permissions and privacy

- [ ] Every manifest permission is required and described in the store form.
- [ ] `PRIVACY_POLICY.md` matches current data flows.
- [ ] The public privacy-policy URL is available.
- [ ] Local `ws://` transport is not described as TLS-encrypted.
- [ ] Screenshot and console debugger usage is disclosed.
- [ ] No analytics or remote runtime code was added.

## Store listing

- [ ] `STORE_LISTING.md` matches current tools and limitations.
- [ ] Current extension screenshots are captured at accepted dimensions.
- [ ] Icons and promotional assets meet current Chrome Store requirements.
- [ ] Support, source, documentation, and privacy links work.
- [ ] Version and release notes are updated.

## Submission and rollout

- [ ] Upload the inspected ZIP.
- [ ] Complete data-use and permission justifications.
- [ ] Submit for review.
- [ ] Record the submitted ZIP hash and source commit privately.
- [ ] After approval, publish the compatible npm server.
- [ ] Tag the synchronized release and publish release notes.
- [ ] Run a production install/pair/tool smoke test.
- [ ] Monitor connection and tool failures during rollout.

Publishing and rollout remain explicit maintainer actions; automated tests do
not upload or publish artifacts.
