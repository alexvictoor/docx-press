# Test list

The Canon TDD list. Pick one item, make it a failing test, make it pass, refactor, tick it.
Add an item as soon as you think of it. Never write two tests ahead of the code.

## 1. Tracer
- [x] renders a one-paragraph document to a PDF whose text reads back
- [x] refuses a file that is not a docx, with a typed error
- [x] returns an A4 or Letter page from `w:pgSz`

## 2. Line breaking and pages
- [x] wraps a paragraph at the right margin
- [x] stacks paragraphs one below the other
- [x] starts a new page when the text reaches the bottom margin
- [x] starts a new page on `w:br w:type="page"`
- [x] starts a new line on `w:br`
- [x] keeps a word longer than the line inside the margins
- [ ] breaks lines by UAX #14 (hyphens, CJK, no-break space)

## 3. Run properties
- [x] applies the font size of `w:sz`
- [x] picks the bold and the italic face
- [x] treats `w:b w:val="0"` as not bold
- [ ] applies `w:color`
- [x] keeps a line of mixed sizes on one baseline
- [x] gives an empty paragraph the height of its paragraph mark
- [x] picks the family of `w:rFonts` for Latin text
- [ ] picks the family of `w:rFonts` for the other scripts (eastAsia, cs)
- [x] falls back to a metric-compatible family, with a warning
- [x] falls back to the first font for any other family, with a warning
- [x] warns when a family lacks the bold or the italic face
- [x] lists the fonts that the text of a document needs
- [ ] underlines, strikes, highlights and shades
- [ ] applies caps, small caps, super and subscript, spacing, position
- [ ] hides `w:vanish` text

## 4. Styles
- [x] applies `w:docDefaults`
- [x] applies the default paragraph style
- [x] applies a paragraph style, then its `w:basedOn` chain
- [x] applies a character style over a paragraph style
- [x] lets a direct property win over a style
- [x] toggles `w:b` between style levels
- [x] resolves theme fonts
- [ ] resolves theme colours
- [x] survives a `w:basedOn` cycle

## 5. Paragraph properties
- [x] centres and right-aligns with `w:jc`
- [ ] justifies every line but the last
- [ ] indents left, right, first line and hanging
- [ ] adds spacing before and after, and collapses contextual spacing
- [ ] applies line spacing: auto, exact, at least
- [ ] honours keepNext, keepLines, pageBreakBefore, widowControl
- [ ] draws paragraph borders and shading
- [ ] aligns on tab stops: left, centre, right, decimal, with leaders

## 6. Text shaping
- [ ] kerns and applies ligatures
- [ ] orders bidirectional text
- [ ] falls back per glyph when a font lacks a character
- [x] warns when no font has a character

## 7. Sections
- [ ] applies page size, margins and orientation per section
- [ ] starts a section on the next, even or odd page, or continuously
- [ ] lays out columns

## 8. Lists
- [ ] numbers a list from `numbering.xml`
- [ ] formats levels: decimal, letter, roman, bullet, multi-level text
- [ ] restarts and overrides numbering

## 9. Tables
- [ ] lays out cells in a fixed grid
- [ ] sizes columns with autofit
- [ ] merges cells with gridSpan and vMerge
- [ ] resolves border conflicts, shading and cell margins
- [ ] applies conditional table styles
- [ ] splits a row across pages, repeats header rows
- [ ] nests tables
- [x] shows the text of a table one cell below the other, with a warning, until tables exist

## 10. Images and drawings
- [ ] places an inline PNG and JPEG
- [ ] anchors a floating image and wraps text around it
- [ ] draws DrawingML shapes and text boxes
- [ ] draws the fallback of `mc:AlternateContent`
- [ ] draws charts, SmartArt, EMF, WMF, VML

## 11. Headers, footers, fields
- [ ] draws the header and footer, per first, even and default type
- [ ] computes PAGE and NUMPAGES
- [ ] shows the cached result of any other field
- [ ] links hyperlinks and bookmarks, and builds the PDF outline

## 12. Notes and review
- [ ] places footnotes at the bottom of their page, endnotes at the end
- [x] shows insertions, hides deletions
- [ ] draws comments, on option

## 13. Maths
- [ ] lays out OMML

## 14. Robustness
- [x] skips an unknown element and reports a warning
- [x] reads entities and character references
- [x] reports the parts it does not read
- [ ] returns one of its own errors on any malformed input (fuzzing)
- [ ] reads the main part from the package relationships, not a fixed path
- [ ] reads the strict namespace variant
- [ ] ignores a size or a page length that is zero, negative, infinite or not a number
- [ ] rejects a zip bomb
- [ ] reports an encrypted document

## 15. Font sources
- [x] asks the sources in order, the exact family before any substitute
- [x] fetches a face once for two documents
- [x] keeps a font embedded in one document away from another
- [x] treats a failing source and an unreadable file as a miss, with a warning, and asks again next time
- [x] caps the number of faces one document may request
- [x] fetches fonts from a folder or a URL, whatever the family name contains
- [x] reads the installed fonts, and lists them once
- [x] reads the fonts embedded in the document
- [x] reads WOFF2 files
- [x] draws each character with the file of the font that has it
- [x] downloads the free fonts of Google Fonts, only the files of the scripts in use
- [ ] asks Google for the regular style of a family that has no bold or italic
- [ ] reads font collections (.ttc)
- [ ] refuses to embed a font whose licence bits forbid it

## 16. Hosts and speed
- [x] renders in Node
- [ ] keeps only the glyphs in use of a CFF font
- [ ] renders in a browser, as an automated test (checked by hand with `try.html`)
- [x] names the PDF of the demo page, and renders its sample without a warning
- [ ] opens a docx in the demo page, as an automated test (checked by hand)
- [ ] renders in a browser worker
- [ ] renders 100 pages under a time budget
- [ ] keeps the browser file under a size budget
- [ ] matches the page and line breaks of Word on a corpus of real documents
