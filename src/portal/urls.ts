export const PORTAL_ORIGIN = 'https://portal.nap.gsic.titech.ac.jp'

export const LOGIN_URL = `${PORTAL_ORIGIN}/GetAccess/Login`

export const PASSWORD_FORM_URL = `${LOGIN_URL}?Template=userpass_key&AUTHMETHOD=UserPassword`

export const RESOURCE_LIST_URL = `${PORTAL_ORIGIN}/GetAccess/ResourceList`

/**
 * The page the user should land on after logging in: the resource they were
 * originally heading to (passed by GetAccess as URI / GAURI), or the
 * resource list.
 */
export const destinationAfterLogin = (currentUrl: string): string => {
  const params = new URL(currentUrl).searchParams
  return params.get('URI') ?? params.get('GAURI') ?? RESOURCE_LIST_URL
}
