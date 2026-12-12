import { HTMLElement, parse } from 'node-html-parser'

/** One cell of the matrix card: column A-J (0-9) and row 1-7 (0-6). */
export type MatrixCoordinate = { column: number; row: number }

export type FormFields = Record<string, string>

/**
 * What the GetAccess server showed us. The login flow only needs to know
 * which of these it is looking at and the hidden fields to send back.
 */
export type Page = { url: string; title: string } & (
  | { kind: 'PASSWORD_FORM'; fields: FormFields }
  | { kind: 'OTP_METHOD_SELECT'; fields: FormFields; hasMatrix: boolean }
  | { kind: 'MATRIX_FORM'; fields: FormFields; coordinates: MatrixCoordinate[] }
  | { kind: 'LOGIN_REJECTED' }
  | { kind: 'OTHER' }
)

/** URL parameters worth showing when diagnosing a page; none carry secrets. */
const DIAGNOSTIC_PARAMS = ['Template', 'AUTHMETHOD', 'GAREASONCODE', 'Message']

/**
 * A one-line description of a page for error reports: what we took it for,
 * its title and where it was. Never form values.
 */
export const describePage = (page: Page): string => {
  const url = new URL(page.url)
  const params = DIAGNOSTIC_PARAMS.filter((name) => url.searchParams.has(name))
    .map((name) => `${name}=${url.searchParams.get(name)}`)
    .join('&')
  return `${page.kind} "${page.title}" ${url.host}${url.pathname}${params ? `?${params}` : ''}`
}

const MATRIX_OPTION = 'GridAuthOption'

const stripScripts = (html: string) =>
  html.replace(/<script.*?>[\s\S]*?<\/script>/gi, '')

const parseDocument = (html: string) =>
  parse(html, { voidTag: { tags: ['option', 'input'] } })

const extractInputs = (root: HTMLElement): FormFields =>
  Object.fromEntries(
    root
      .getElementsByTagName('input')
      .filter((input) => input.attrs['name'])
      .map((input) => [input.attrs['name'], input.attrs['value'] ?? '']),
  )

/** Hidden fields plus every <select>, choosing the matrix method where offered. */
const extractOtpMethodFields = (root: HTMLElement): FormFields => {
  const fields = extractInputs(root)
  for (const select of root.getElementsByTagName('select')) {
    const values = select
      .getElementsByTagName('option')
      .map((option) => option.attrs['value'])
    fields[select.attrs['name']] = values.includes(MATRIX_OPTION)
      ? MATRIX_OPTION
      : values[0]
  }
  return fields
}

export const extractMatrixCoordinates = (html: string): MatrixCoordinate[] =>
  Array.from(html.matchAll(/\[([A-J]),([1-7])\]/g))
    .slice(0, 3)
    .map(([, column, row]) => ({
      column: column.charCodeAt(0) - 'A'.charCodeAt(0),
      row: Number(row) - 1,
    }))

/**
 * Judge by content first: GetAccess carries GAREASONCODE in the URL of
 * pages that are not rejections, such as the matrix form after a correct
 * password (GAREASONCODE=13). The URL only decides pages we do not recognise.
 */
export const parsePage = (html: string, url: string): Page => {
  const text = stripScripts(html)
  const root = parseDocument(html)
  const page = {
    url,
    title: root.querySelector('title')?.text.trim().replace(/\s+/g, ' ') ?? '',
  }

  if (root.querySelector('input[name="usr_password"]')) {
    return { ...page, kind: 'PASSWORD_FORM', fields: extractInputs(root) }
  }
  if (text.includes('Select Label for OTP') || text.includes('Token Only')) {
    return {
      ...page,
      kind: 'OTP_METHOD_SELECT',
      fields: extractOtpMethodFields(root),
      hasMatrix: root
        .getElementsByTagName('option')
        .some((option) => option.attrs['value'] === MATRIX_OPTION),
    }
  }
  const coordinates = extractMatrixCoordinates(html)
  if (coordinates.length === 3) {
    return {
      ...page,
      kind: 'MATRIX_FORM',
      fields: extractInputs(root),
      coordinates,
    }
  }
  const { searchParams } = new URL(url)
  if (
    searchParams.get('Message') === 'fail' ||
    searchParams.has('GAREASONCODE')
  ) {
    return { ...page, kind: 'LOGIN_REJECTED' }
  }
  return { ...page, kind: 'OTHER' }
}
