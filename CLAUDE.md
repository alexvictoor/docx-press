# docx-press

Read [`README.md`](README.md) for the commands and [`docs/DECISIONS.md`](docs/DECISIONS.md) for the choices.

## Canon TDD
1. Pick one item of [`docs/TEST_LIST.md`](docs/TEST_LIST.md).
2. Write one test. Run it and see it fail for the expected reason.
3. Write the least code that makes it and all the others pass.
4. Refactor on green only.
5. Tick the item. Add the items you thought of on the way.

## Rules
- A test shows its input as inline XML and its expected value written out. No snapshots, no comparison of PDF bytes.
- Test names start with a third-person verb.
- Take a position or a size from ECMA-376 or from what Word does, not from what the code returns.
- Anything read and not rendered goes through `XmlReader.warn` or `Package.unreadParts`.
- A new package has a friendly licence and gets a row in `docs/DECISIONS.md`.
- Compare the benchmark before and after a change to a hot path. Run it alone.
- Never commit a customer document or a proprietary font.
