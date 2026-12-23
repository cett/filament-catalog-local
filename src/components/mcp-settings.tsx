import { DataTable } from "@/components/data-table";
import { McpSwitchForm, McpTokenCreateForm, RestSwitchForm, RevokeTokenButton } from "@/components/mcp-settings-forms";
import { Section } from "@/components/ui";
import { getT } from "@/i18n/server";
import { makeFormat } from "@/lib/format";
import { listApiTokens } from "@/server/api-tokens/store";
import { getMcpEnabled, getRestEnabled } from "@/server/app-settings";
import { getMoneyScope } from "@/server/system-currency";

/**
 * The agent access card of the settings page (MCP and REST): the two switches (each off by default, each a form of its own), the tokens (a list the server renders, so the times are formatted
 * once and there is no client/server difference), the form that makes one and the hint for the agent's side. The tokens stay
 * manageable with the switch off; the endpoint is a 404 then. `endpoint` is the address this page was reached at plus /api/mcp.
 */
export async function McpSettings({ endpoint }: { endpoint: string }) {
  const { t, locale } = await getT();
  const f = makeFormat(locale, getMoneyScope());
  const tokens = listApiTokens();
  const enabled = getMcpEnabled();
  const restEnabled = getRestEnabled();
  // the REST address is on the same host as the MCP one: /api/v1/<capability>
  const restEndpoint = endpoint.replace(/\/api\/mcp$/, "/api/v1/<name>");
  return (
    // min-w-0: a grid item is as wide as its content by default (min-width: auto), so the token table would stretch the card and the
    // whole page; with it the card keeps the width of its column and the table scrolls in its own wrapper.
    <Section size="lg" title={t("settings.mcp.title")} titleId="settings-mcp" className="min-w-0 lg:col-span-2">
      <div className="space-y-5">
        <p className="text-sm leading-relaxed text-muted">{t("settings.mcp.sub")}</p>
        <p className="text-sm leading-relaxed text-muted" data-testid="mcp-scope">
          {t("settings.mcp.scope")}
        </p>
        <McpSwitchForm enabled={enabled} />
        <RestSwitchForm enabled={restEnabled} />
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{t("settings.mcp.tokens")}</h3>
          {tokens.length === 0 ? (
            <p className="text-sm text-muted" data-testid="mcp-no-tokens">
              {t("settings.mcp.tokens.none")}
            </p>
          ) : (
            <DataTable>
              <thead>
                <tr>
                  <th>{t("settings.mcp.col.name")}</th>
                  <th>{t("settings.mcp.col.prefix")}</th>
                  <th>{t("settings.mcp.col.created")}</th>
                  <th>{t("settings.mcp.col.lastUsed")}</th>
                  <th>{t("settings.mcp.col.status")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tokens.map((k) => (
                  <tr key={k.id} data-testid={`mcp-token-${k.name}`}>
                    <td className="font-medium">{k.name}</td>
                    <td className="mono text-xs text-muted">{k.prefix}...</td>
                    <td className="whitespace-nowrap text-muted">{f.dateTime(k.createdAt)}</td>
                    <td className="whitespace-nowrap text-muted">
                      {k.lastUsedAt ? f.dateTime(k.lastUsedAt) : t("settings.mcp.neverUsed")}
                    </td>
                    <td>
                      {k.revokedAt ? (
                        <span className="badge badge-warn">{t("settings.mcp.status.revoked", { at: f.dateTime(k.revokedAt) })}</span>
                      ) : (
                        <span className="badge">{t("settings.mcp.status.active")}</span>
                      )}
                    </td>
                    <td>{k.revokedAt ? null : <RevokeTokenButton id={k.id} name={k.name} />}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </div>
        <McpTokenCreateForm />
        <div className="space-y-1 text-xs text-muted">
          <p className="font-medium text-fg">{t("settings.mcp.usage")}</p>
          <p>
            {t("settings.mcp.usage.endpoint")} <span className="mono text-fg">{endpoint}</span>
          </p>
          <p>
            {t("settings.rest.usage.endpoint")} <span className="mono text-fg">{restEndpoint}</span>
          </p>
          <p>
            {t("settings.mcp.usage.header")} <span className="mono text-fg">Authorization: Bearer &lt;token&gt;</span>
          </p>
        </div>
      </div>
    </Section>
  );
}
