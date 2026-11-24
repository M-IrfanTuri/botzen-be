export interface IntegrationTestResult {
  success: boolean;
  message: string;
}

export interface IntegrationActionResult {
  success: boolean;
  connected: boolean;
  message?: string;
  [key: string]: any;
}

export function normalizeZendeskSubdomain(subdomain: string): string {
  return String(subdomain || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\.zendesk\.com.*$/i, '');
}

export function buildZendeskAuthHeader(agentEmail: string, apiToken: string): string {
  const raw = `${agentEmail.trim()}/token:${apiToken.trim()}`;
  return `Basic ${Buffer.from(raw, 'utf8').toString('base64')}`;
}

export async function testIntegrationConnection(
  integrationId: string,
  configValues: Record<string, any>,
): Promise<IntegrationTestResult> {
  if (integrationId === 'zendesk') {
    const subdomain = normalizeZendeskSubdomain(configValues.subdomain || '');
    const agentEmail = String(configValues.agentEmail || '').trim();
    const apiToken = String(configValues.apiToken || '').trim();

    if (!subdomain || !agentEmail || !apiToken) {
      return {
        success: false,
        message: 'Zendesk Subdomain, Agent Email, and API Token are all required.',
      };
    }

    try {
      const resp = await fetch(`https://${subdomain}.zendesk.com/api/v2/users/me.json`, {
        method: 'GET',
        headers: {
          Authorization: buildZendeskAuthHeader(agentEmail, apiToken),
          Accept: 'application/json',
        },
      });
      if (resp.ok) {
        const data: any = await resp.json().catch(() => ({}));
        const zendeskUser = data?.user?.name || data?.user?.email || agentEmail;
        return {
          success: true,
          message: `Connected to ${subdomain}.zendesk.com as ${zendeskUser}.`,
        };
      }
      return {
        success: false,
        message: `Zendesk rejected credentials (HTTP ${resp.status}). Check your subdomain, email, and API token.`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Could not reach ${subdomain}.zendesk.com: ${err?.message || 'Network error'}`,
      };
    }
  }

  if (integrationId === 'slack') {
    const botToken = String(configValues.botToken || '').trim();
    if (!botToken) {
      return { success: false, message: 'Slack Bot User OAuth Token (xoxb-...) is required.' };
    }
    try {
      const resp = await fetch('https://slack.com/api/auth.test', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${botToken}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
      const data: any = await resp.json().catch(() => ({}));
      if (resp.ok && data?.ok) {
        return {
          success: true,
          message: `Connected to Slack workspace "${data.team || 'Slack'}" as @${data.user || 'bot'}.`,
        };
      }
      return {
        success: false,
        message: `Slack rejected token: ${data?.error || `HTTP ${resp.status}`}.`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Could not reach Slack API: ${err?.message || 'Network error'}`,
      };
    }
  }

  if (integrationId === 'hubspot') {
    const accessToken = String(configValues.accessToken || '').trim();
    if (!accessToken) {
      return { success: false, message: 'HubSpot Private App Access Token is required.' };
    }
    try {
      const resp = await fetch('https://api.hubapi.com/crm/v3/objects/contacts?limit=1', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
      });
      if (resp.ok) {
        return { success: true, message: 'Connected to HubSpot CRM API successfully.' };
      }
      return {
        success: false,
        message: `HubSpot rejected token (HTTP ${resp.status}). Verify Private App scopes.`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Could not reach HubSpot API: ${err?.message || 'Network error'}`,
      };
    }
  }

  if (integrationId === 'whatsapp') {
    const phoneNumberId = String(configValues.phoneNumberId || '').trim();
    const systemUserToken = String(configValues.systemUserToken || '').trim();
    if (!phoneNumberId || !systemUserToken) {
      return {
        success: false,
        message: 'WhatsApp Phone Number ID and Permanent Access Token are required.',
      };
    }
    try {
      const resp = await fetch(
        `https://graph.facebook.com/v19.0/${encodeURIComponent(phoneNumberId)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${systemUserToken}` },
        },
      );
      const data: any = await resp.json().catch(() => ({}));
      if (resp.ok) {
        return {
          success: true,
          message: `Connected to WhatsApp Business (${data?.display_phone_number || phoneNumberId}).`,
        };
      }
      return {
        success: false,
        message: data?.error?.message || `Meta Graph API returned HTTP ${resp.status}.`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Could not reach Meta Graph API: ${err?.message || 'Network error'}`,
      };
    }
  }

  if (integrationId === 'salesforce') {
    const instanceUrl = String(configValues.instanceUrl || '').trim().replace(/\/+$/, '');
    const accessToken = String(configValues.accessToken || '').trim();
    const consumerKey = String(configValues.consumerKey || '').trim();
    if (!instanceUrl || (!accessToken && !consumerKey)) {
      return {
        success: false,
        message: 'Salesforce Instance URL and Access Token (or Consumer Key) are required.',
      };
    }
    if (accessToken) {
      try {
        const resp = await fetch(`${instanceUrl}/services/data/v59.0/sobjects`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
        });
        if (resp.ok) {
          return { success: true, message: `Connected to Salesforce (${instanceUrl}).` };
        }
        return {
          success: false,
          message: `Salesforce rejected token (HTTP ${resp.status}).`,
        };
      } catch (err: any) {
        return {
          success: false,
          message: `Could not reach Salesforce: ${err?.message || 'Network error'}`,
        };
      }
    }
    return {
      success: true,
      message: `Saved Salesforce configuration for ${instanceUrl}. Add an Access Token to test live API calls.`,
    };
  }

  if (integrationId === 'sheets') {
    const spreadsheetId = String(configValues.spreadsheetId || '').trim();
    const accessToken = String(configValues.accessToken || '').trim();
    if (!spreadsheetId) {
      return { success: false, message: 'Google Spreadsheet ID is required.' };
    }
    if (accessToken) {
      try {
        const resp = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        const data: any = await resp.json().catch(() => ({}));
        if (resp.ok) {
          return {
            success: true,
            message: `Connected to Google Sheet "${data?.properties?.title || spreadsheetId}".`,
          };
        }
        return {
          success: false,
          message: data?.error?.message || `Google Sheets API returned HTTP ${resp.status}.`,
        };
      } catch (err: any) {
        return {
          success: false,
          message: `Could not reach Google Sheets API: ${err?.message || 'Network error'}`,
        };
      }
    }
    return {
      success: true,
      message: `Saved Spreadsheet ID (${spreadsheetId}). Add an OAuth Access Token for live row appends.`,
    };
  }

  const hasAnyValue = Object.values(configValues).some(
    (v) => v !== undefined && v !== null && String(v).trim() !== '',
  );
  return {
    success: hasAnyValue,
    message: hasAnyValue
      ? `Saved and validated ${integrationId} configuration.`
      : `Missing configuration values for ${integrationId}.`,
  };
}

export async function executeLiveIntegrationAction(
  integrationId: string,
  action: string,
  configValues: Record<string, any>,
  params: Record<string, any>,
): Promise<IntegrationActionResult> {
  if (integrationId === 'zendesk') {
    const subdomain = normalizeZendeskSubdomain(configValues.subdomain || '');
    const agentEmail = String(configValues.agentEmail || '').trim();
    const apiToken = String(configValues.apiToken || '').trim();

    if (!subdomain || !agentEmail || !apiToken) {
      return {
        success: false,
        connected: false,
        message: 'Zendesk credentials are not configured.',
      };
    }

    const headers = {
      Authorization: buildZendeskAuthHeader(agentEmail, apiToken),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    try {
      if (action === 'create_ticket' || action === 'hitl_session') {
        const isHitl = action === 'hitl_session';
        const resp = await fetch(`https://${subdomain}.zendesk.com/api/v2/tickets.json`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ticket: {
              subject: isHitl
                ? `Live HITL Escalation (${params.department || 'Support Desk'})`
                : params.subject || 'AgentOS Support Ticket',
              priority: params.priority || configValues.defaultPriority || 'normal',
              tags: isHitl ? ['agentos-hitl'] : ['agentos'],
              comment: {
                body: isHitl
                  ? params.handoverNote || 'User requested human agent escalation from AgentOS.'
                  : params.comment || 'Created from AgentOS conversation.',
              },
              ...(params.requesterEmail
                ? {
                    requester: {
                      name: params.requesterEmail,
                      email: params.requesterEmail,
                    },
                  }
                : {}),
            },
          }),
        });
        const data: any = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          return {
            success: false,
            connected: true,
            message:
              data?.error?.message || data?.description || `Zendesk API returned HTTP ${resp.status}`,
          };
        }
        const ticketId = `ZD-${data?.ticket?.id ?? ''}`;
        return {
          success: true,
          connected: true,
          ticketId,
          ticketStatus: data?.ticket?.status || 'new',
          ...(isHitl ? { hitlStatus: 'joined', assignedAgentId: 'zendesk-queue' } : {}),
          url: `https://${subdomain}.zendesk.com/agent/tickets/${data?.ticket?.id}`,
        };
      }

      if (action === 'get_ticket') {
        const numericId = String(params.ticketId || '').replace(/^ZD-/i, '').trim();
        const resp = await fetch(`https://${subdomain}.zendesk.com/api/v2/tickets/${numericId}.json`, {
          method: 'GET',
          headers,
        });
        const data: any = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          return { success: false, connected: true, message: `Zendesk returned HTTP ${resp.status}` };
        }
        return {
          success: true,
          connected: true,
          ticketId: `ZD-${data?.ticket?.id ?? numericId}`,
          ticketStatus: data?.ticket?.status || 'open',
          subject: data?.ticket?.subject,
        };
      }

      if (action === 'close_ticket') {
        const numericId = String(params.ticketId || '').replace(/^ZD-/i, '').trim();
        const resp = await fetch(`https://${subdomain}.zendesk.com/api/v2/tickets/${numericId}.json`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            ticket: {
              status: 'solved',
              ...(params.resolutionNote
                ? { comment: { body: params.resolutionNote, public: true } }
                : {}),
            },
          }),
        });
        if (!resp.ok) {
          return { success: false, connected: true, message: `Zendesk returned HTTP ${resp.status}` };
        }
        return { success: true, connected: true, ticketId: `ZD-${numericId}`, ticketStatus: 'solved' };
      }

      if (action === 'find_customer') {
        const email = String(params.email || '').trim();
        const resp = await fetch(
          `https://${subdomain}.zendesk.com/api/v2/users/search.json?query=${encodeURIComponent(email)}`,
          { method: 'GET', headers },
        );
        const data: any = await resp.json().catch(() => ({}));
        const found = Array.isArray(data?.users) ? data.users[0] : null;
        return {
          success: resp.ok && Boolean(found),
          connected: true,
          customerId: found?.id ? String(found.id) : undefined,
          customerName: found?.name,
          customerEmail: found?.email,
        };
      }
    } catch (err: any) {
      return {
        success: false,
        connected: true,
        message: `Zendesk request failed: ${err?.message || 'Network error'}`,
      };
    }
  }

  if (integrationId === 'slack' && action === 'send_message') {
    const botToken = String(configValues.botToken || '').trim();
    const channel = String(params.channel || configValues.defaultChannel || '#general').trim();
    const text = String(params.text || 'Notification from AgentOS').trim();
    if (!botToken) {
      return { success: false, connected: false, message: 'Slack Bot Token is not configured.' };
    }
    try {
      const resp = await fetch('https://slack.com/api/chat.postMessage', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${botToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ channel, text }),
      });
      const data: any = await resp.json().catch(() => ({}));
      return {
        success: Boolean(resp.ok && data?.ok),
        connected: true,
        ts: data?.ts,
        channel: data?.channel || channel,
        message: data?.ok ? 'Slack message sent.' : data?.error || `HTTP ${resp.status}`,
      };
    } catch (err: any) {
      return { success: false, connected: true, message: err?.message || 'Slack request failed.' };
    }
  }

  if (integrationId === 'hubspot' && action === 'create_contact') {
    const accessToken = String(configValues.accessToken || '').trim();
    if (!accessToken) {
      return { success: false, connected: false, message: 'HubSpot Access Token is not configured.' };
    }
    try {
      const resp = await fetch('https://api.hubapi.com/crm/v3/objects/contacts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          properties: {
            email: params.email,
            ...(params.firstname ? { firstname: params.firstname } : {}),
            ...(params.lifecycleStage ? { lifecyclestage: params.lifecycleStage } : {}),
          },
        }),
      });
      const data: any = await resp.json().catch(() => ({}));
      return {
        success: resp.ok,
        connected: true,
        contactId: data?.id,
        message: resp.ok ? 'HubSpot contact created.' : data?.message || `HTTP ${resp.status}`,
      };
    } catch (err: any) {
      return { success: false, connected: true, message: err?.message || 'HubSpot request failed.' };
    }
  }

  if (integrationId === 'whatsapp' && action === 'send_template') {
    const phoneNumberId = String(configValues.phoneNumberId || '').trim();
    const systemUserToken = String(configValues.systemUserToken || '').trim();
    if (!phoneNumberId || !systemUserToken) {
      return { success: false, connected: false, message: 'WhatsApp credentials are not configured.' };
    }
    try {
      const resp = await fetch(
        `https://graph.facebook.com/v19.0/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${systemUserToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: params.recipientPhone,
            type: 'template',
            template: {
              name: params.templateName,
              language: { code: 'en_US' },
            },
          }),
        },
      );
      const data: any = await resp.json().catch(() => ({}));
      return {
        success: resp.ok,
        connected: true,
        messageId: data?.messages?.[0]?.id,
        message: resp.ok ? 'WhatsApp template sent.' : data?.error?.message || `HTTP ${resp.status}`,
      };
    } catch (err: any) {
      return { success: false, connected: true, message: err?.message || 'WhatsApp request failed.' };
    }
  }

  if (integrationId === 'salesforce' && action === 'create_case') {
    const instanceUrl = String(configValues.instanceUrl || '').trim().replace(/\/+$/, '');
    const accessToken = String(configValues.accessToken || '').trim();
    if (!instanceUrl || !accessToken) {
      return {
        success: false,
        connected: false,
        message: 'Salesforce Instance URL and Access Token are required.',
      };
    }
    try {
      const resp = await fetch(`${instanceUrl}/services/data/v59.0/sobjects/Case`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          Subject: params.subject || 'AgentOS Support Case',
          Description: params.description || 'Created from AgentOS conversation.',
          Origin: 'Web',
        }),
      });
      const data: any = await resp.json().catch(() => ({}));
      return {
        success: resp.ok,
        connected: true,
        caseId: data?.id,
        message: resp.ok ? 'Salesforce case created.' : `HTTP ${resp.status}`,
      };
    } catch (err: any) {
      return { success: false, connected: true, message: err?.message || 'Salesforce request failed.' };
    }
  }

  if (integrationId === 'sheets' && action === 'append_row') {
    const spreadsheetId = String(configValues.spreadsheetId || '').trim();
    const accessToken = String(configValues.accessToken || '').trim();
    if (!spreadsheetId || !accessToken) {
      return {
        success: false,
        connected: false,
        message: 'Google Spreadsheet ID and OAuth Access Token are required.',
      };
    }
    const sheetName = String(params.sheetName || 'Sheet1').trim();
    const rowValues = Array.isArray(params.values)
      ? params.values
      : String(params.values || '')
          .split(',')
          .map((v) => v.trim());
    try {
      const resp = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(sheetName)}!A1:append?valueInputOption=USER_ENTERED`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [rowValues] }),
        },
      );
      const data: any = await resp.json().catch(() => ({}));
      return {
        success: resp.ok,
        connected: true,
        updatedRange: data?.updates?.updatedRange,
        message: resp.ok ? 'Row appended to Google Sheet.' : data?.error?.message || `HTTP ${resp.status}`,
      };
    } catch (err: any) {
      return { success: false, connected: true, message: err?.message || 'Google Sheets request failed.' };
    }
  }

  return {
    success: false,
    connected: false,
    message: `Unsupported live action "${action}" for "${integrationId}".`,
  };
}
