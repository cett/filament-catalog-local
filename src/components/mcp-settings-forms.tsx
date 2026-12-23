"use client";

// The interactive parts of the agent access card on the settings page: the two switches (MCP and REST), the form that makes a token (and shows the new token
// once, with a copy button) and the revoke button with its confirmation. The list itself is rendered on the server (mcp-settings.tsx).
// The raw token lives only in the state of the create form: no URL, no flash message, no storage.

import { useActionState, useRef, useState } from "react";
import {
  createApiTokenAction,
  revokeApiTokenAction,
  saveMcpEnabledAction,
  saveRestEnabledAction,
  type CreatedTokenState,
} from "@/app/settings-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { SavedNote } from "@/components/saved-note";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";

const INITIAL: FormState = { ok: false, errors: [] };
const INITIAL_CREATE: CreatedTokenState = { ok: false, errors: [] };

export function McpSwitchForm({ enabled }: { enabled: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveMcpEnabledAction, INITIAL);
  return (
    <form action={action} className="space-y-3" aria-busy={pending}>
      <FormErrors errors={state.errors} title={t("settings.errors")} />
      {state.ok && <SavedNote>{t("settings.saved")}</SavedNote>}
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          id="settings-mcp-enabled"
          name="mcp_enabled"
          value="on"
          className="mt-1 h-4 w-4"
          defaultChecked={state.values ? state.values.mcp_enabled === "on" : enabled}
          aria-describedby="settings-mcp-enabled-hint"
        />
        <span>
          <span className="font-medium">{t("settings.mcp.enabled")}</span>
          <span id="settings-mcp-enabled-hint" className="mt-1 block text-xs text-faint">
            {t("settings.mcp.enabled.hint")}
          </span>
        </span>
      </label>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {t("settings.save")}
      </button>
    </form>
  );
}

/** The switch of the REST endpoint: a form of its own, like the MCP one, so each channel is switched and saved on its own. */
export function RestSwitchForm({ enabled }: { enabled: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveRestEnabledAction, INITIAL);
  return (
    <form action={action} className="space-y-3" aria-busy={pending}>
      <FormErrors errors={state.errors} title={t("settings.errors")} />
      {state.ok && <SavedNote>{t("settings.saved")}</SavedNote>}
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          id="settings-rest-enabled"
          name="rest_enabled"
          value="on"
          className="mt-1 h-4 w-4"
          defaultChecked={state.values ? state.values.rest_enabled === "on" : enabled}
          aria-describedby="settings-rest-enabled-hint"
        />
        <span>
          <span className="font-medium">{t("settings.rest.enabled")}</span>
          <span id="settings-rest-enabled-hint" className="mt-1 block text-xs text-faint">
            {t("settings.rest.enabled.hint")}
          </span>
        </span>
      </label>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {t("settings.save")}
      </button>
    </form>
  );
}

export function McpTokenCreateForm() {
  const t = useT();
  const [state, action, pending] = useActionState(createApiTokenAction, INITIAL_CREATE);
  // the token that was hidden by the user, so a new one (a different value) shows again
  const [hidden, setHidden] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const created = state.created && state.created.token !== hidden ? state.created : null;

  const copy = async () => {
    field.current?.select();
    try {
      await navigator.clipboard.writeText(created!.token);
      setCopied(true);
    } catch {
      // no clipboard in this context (plain http on a LAN address): the field is selected, the user copies it by hand
      setCopied(false);
    }
  };

  return (
    <div className="space-y-3">
      <form action={action} className="space-y-3" aria-busy={pending}>
        <FormErrors errors={state.errors} title={t("settings.errors")} />
        <Field
          label={t("settings.mcp.tokenName")}
          htmlFor="settings-mcp-token-name"
          hint={t("settings.mcp.tokenName.hint")}
          hintId="settings-mcp-token-name-hint"
        >
          <input
            id="settings-mcp-token-name"
            name="token_name"
            className="input"
            maxLength={64}
            defaultValue={state.values ? state.values.token_name : ""}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="settings-mcp-token-name-hint"
          />
        </Field>
        <p
          role="note"
          data-testid="mcp-write-warning"
          className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm leading-relaxed text-warn"
        >
          {t("settings.mcp.writes.warn")}
        </p>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {t("settings.mcp.create")}
        </button>
      </form>
      {created && (
        <div role="status" className="space-y-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm" data-testid="mcp-new-token">
          <p className="font-medium">{t("settings.mcp.created", { name: created.name })}</p>
          <p className="text-xs">{t("settings.mcp.created.warn")}</p>
          <Field label={t("settings.mcp.created.field")}>
            <input
              ref={field}
              readOnly
              value={created.token}
              className="input mono min-w-0 text-xs"
              onFocus={(e) => e.currentTarget.select()}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn" onClick={copy}>
              {copied ? t("settings.mcp.created.copied") : t("settings.mcp.created.copy")}
            </button>
            <button type="button" className="btn" onClick={() => setHidden(created.token)}>
              {t("settings.mcp.created.hide")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RevokeTokenButton({ id, name }: { id: number; name: string }) {
  const t = useT();
  return (
    <form
      action={revokeApiTokenAction}
      onSubmit={(e) => {
        if (!window.confirm(t("settings.mcp.revoke.confirm", { name }))) e.preventDefault();
      }}
    >
      <input type="hidden" name="token_id" value={id} />
      <button type="submit" className="btn btn-danger text-xs" aria-label={t("settings.mcp.revoke.label", { name })}>
        {t("settings.mcp.revoke")}
      </button>
    </form>
  );
}
