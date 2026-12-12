import { LOGIN_URL, PORTAL_ORIGIN } from '../portal/urls'

const RULE_ID = 1

/**
 * The background's requests carry the extension's own Origin and no portal
 * Referer, which fetch cannot override. Rewrite them for our requests to the
 * login endpoint so they look like a form submitted from the portal, as they
 * did when login ran in the content script.
 *
 * Enum values are plain strings: Firefox does not expose the enum objects.
 */
export const installLoginRequestHeaders = () =>
  chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_ID],
    addRules: [
      {
        id: RULE_ID,
        action: {
          type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
          requestHeaders: [
            {
              header: 'Origin',
              operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
              value: PORTAL_ORIGIN,
            },
            {
              header: 'Referer',
              operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
              value: LOGIN_URL,
            },
          ],
        },
        condition: {
          urlFilter: `|${LOGIN_URL}`,
          // Only requests made by this extension, never the user's own.
          initiatorDomains: [self.location.hostname],
          resourceTypes: [
            'xmlhttprequest' as chrome.declarativeNetRequest.ResourceType,
          ],
        },
      },
    ],
  })
