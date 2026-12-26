import { createRenderer, embeddedFonts, fontsFrom, googleFonts } from '../src/browser.ts'
import { pdfNameOf } from './pdf-name.ts'

/** The part of the PDF.js viewer that this page uses. */
interface Viewer {
  readonly initializedPromise: Promise<void>
  open(pdf: { data: Uint8Array; filename: string }): Promise<void>
  close(): Promise<void>
}

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const frame = element<HTMLIFrameElement>('viewer')
const picker = element<HTMLInputElement>('file')
const status = element('status')
const notes = element<HTMLDetailsElement>('notes')

const bytes = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

const viewer = openViewer()
const renderer = Promise.all(['Regular', 'Bold'].map((style) => bytes(`fonts/LiberationSans-${style}.ttf`))).then(
  (anyFamily) => createRenderer({ fonts: [embeddedFonts(), fontsFrom('fonts/'), googleFonts(), ...anyFamily] }),
)

async function openViewer(): Promise<Viewer> {
  if (frame.contentDocument?.readyState !== 'complete' || frame.contentWindow?.location.href === 'about:blank') {
    await new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
  }
  const { PDFViewerApplication } = frame.contentWindow as unknown as { PDFViewerApplication: Viewer }
  await PDFViewerApplication.initializedPromise
  return PDFViewerApplication
}

let latest = 0

async function show(name: string, read: () => Promise<Uint8Array>): Promise<void> {
  const turn = ++latest
  report(`Rendering ${name}…`)
  try {
    const [docx, { render }] = await Promise.all([read(), renderer])
    const start = performance.now()
    const { pdf, warnings } = await render(docx)
    const time = performance.now() - start
    const app = await viewer
    if (turn !== latest) return
    // PDF.js takes the bytes away from this page.
    await app.open({ data: pdf, filename: pdfNameOf(name) })
    if (turn === latest) report(`${name}: rendered in ${time < 10 ? time.toFixed(1) : Math.round(time)} ms`, warnings)
  } catch (error) {
    if (turn !== latest) return
    report(`${name} could not be rendered: ${(error as Error).message}`)
    status.classList.add('failed')
    await (await viewer).close()
  }
}

function report(text: string, warnings: readonly string[] = []): void {
  status.textContent = text
  status.classList.remove('failed')
  notes.hidden = warnings.length === 0
  notes.querySelector('summary')!.textContent = `${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'}`
  notes.querySelector('ul')!.replaceChildren(
    ...warnings.map((warning) => Object.assign(document.createElement('li'), { textContent: warning })),
  )
}

const showFile = (file: File) => show(file.name, async () => new Uint8Array(await file.arrayBuffer()))
const showSample = () => show('sample.docx', () => bytes('sample.docx'))

picker.addEventListener('change', () => {
  const file = picker.files?.[0]
  // Lets the same file be chosen again after an edit.
  if (file) void showFile(file).finally(() => (picker.value = ''))
})
element('sample').addEventListener('click', () => void showSample())

/** The viewer is a document of its own, and would take the files dropped on it. */
function acceptDrops(target: Document): void {
  target.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
  }, true)
  target.addEventListener('drop', (event) => {
    const file = event.dataTransfer?.files[0]
    if (!file) return
    event.preventDefault()
    event.stopPropagation()
    void showFile(file)
  }, true)
}

acceptDrops(document)
void viewer.then(() => acceptDrops(frame.contentDocument!))
void showSample()
