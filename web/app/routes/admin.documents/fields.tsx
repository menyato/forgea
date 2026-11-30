import {
  DOCUMENT_ALIGNS,
  DOCUMENT_HEADERS,
  DOCUMENT_KIND_LABELS,
  DOCUMENT_LIMITS,
  DOCUMENT_LOGOS,
  DOCUMENT_PARTS,
  DOCUMENT_WORDS,
  type DocumentAlign,
  type DocumentForm,
  type DocumentHeader,
  type DocumentKind,
  type DocumentLogo,
  type DocumentSettings,
  type Paper,
  PAPER_KEYS,
  PAPERS,
} from '@forgea/types';
import { tokens } from '@forgea/brand';
import { Button } from '~/components/ui/button';
import {
  CheckboxField,
  Field,
  SelectField,
  TextAreaField,
} from '~/components/ui/field';
import { Panel } from '~/features/admin/admin-ui';
import type { FieldErrors } from '~/lib/forms.server';

const LOGOS: Record<DocumentLogo, string> = {
  full: 'Full logo with the tagline',
  compact: 'Forgea wordmark',
  mark: 'The F alone',
  none: 'No logo',
};
const ALIGNS: Record<DocumentAlign, string> = {
  left: 'Left',
  center: 'In the middle',
  right: 'Right',
};
const HEADERS: Record<DocumentHeader, string> = {
  BAND: 'A coloured band and a line',
  LINE: 'A line',
  PLAIN: 'Plain',
};

type Look = DocumentSettings['look'];
type Business = DocumentSettings['business'];

/** The logo, colours and letters of every form. */
export function LookFields({
  look,
  onChange,
}: {
  look: Look;
  onChange: (look: Look) => void;
}) {
  const set = (patch: Partial<Look>) => onChange({ ...look, ...patch });
  return (
    <Panel title="Logo and look">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Logo"
          name="look.logo"
          value={look.logo}
          onChange={(e) => set({ logo: e.currentTarget.value as DocumentLogo })}
        >
          {DOCUMENT_LOGOS.map((l) => (
            <option key={l} value={l}>
              {LOGOS[l]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Where it is"
          name="look.logoAlign"
          value={look.logoAlign}
          onChange={(e) =>
            set({ logoAlign: e.currentTarget.value as DocumentAlign })
          }
        >
          {DOCUMENT_ALIGNS.map((a) => (
            <option key={a} value={a}>
              {ALIGNS[a]}
            </option>
          ))}
        </SelectField>
        <Field
          label={`Logo width: ${look.logoWidthMm} mm`}
          name="look.logoWidthMm"
          type="range"
          min={DOCUMENT_LIMITS.minLogoMm}
          max={DOCUMENT_LIMITS.maxLogoMm}
          value={look.logoWidthMm}
          onChange={(e) => set({ logoWidthMm: Number(e.currentTarget.value) })}
        />
        <Field
          label={`Letters: ${look.textPercent}%`}
          name="look.textPercent"
          type="range"
          min={DOCUMENT_LIMITS.minTextPercent}
          max={DOCUMENT_LIMITS.maxTextPercent}
          step={5}
          value={look.textPercent}
          onChange={(e) => set({ textPercent: Number(e.currentTarget.value) })}
        />
        <SelectField
          label="Top of the page"
          name="look.header"
          value={look.header}
          onChange={(e) =>
            set({ header: e.currentTarget.value as DocumentHeader })
          }
        >
          {DOCUMENT_HEADERS.map((h) => (
            <option key={h} value={h}>
              {HEADERS[h]}
            </option>
          ))}
        </SelectField>
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <Field
              label="Accent colour"
              name="look.accent"
              type="color"
              value={look.accent ?? tokens.color.light.accent}
              onChange={(e) => set({ accent: e.currentTarget.value })}
            />
          </div>
          <Button
            variant="secondary"
            disabled={look.accent === null}
            onClick={() => set({ accent: null })}
          >
            Brand colour
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** Who the papers come from. */
export function BusinessFields({
  business,
  errors,
  whatsapp,
  onChange,
}: {
  business: Business;
  errors: FieldErrors;
  whatsapp: string | null;
  onChange: (business: Business) => void;
}) {
  const line = (
    key: Exclude<keyof Business, 'address'>,
    label: string,
    hint?: string,
  ) => (
    <Field
      label={label}
      name={`business.${key}`}
      maxLength={DOCUMENT_LIMITS.maxLine}
      value={business[key]}
      error={errors[`business.${key}`]}
      {...(hint ? { hint } : {})}
      onChange={(e) => onChange({ ...business, [key]: e.currentTarget.value })}
    />
  );
  return (
    <Panel title="Your business">
      <div className="grid gap-4 sm:grid-cols-2">
        {line('name', 'Name')}
        {line('tagline', 'What you do')}
        {line(
          'phone',
          'Phone',
          whatsapp ? `Empty: your WhatsApp number, ${whatsapp}` : undefined,
        )}
        {line('email', 'Email')}
        {line('website', 'Website')}
        {line('taxNumber', 'Tax or registration number', 'Empty: not printed')}
      </div>
      <TextAreaField
        label="Address"
        name="business.address"
        rows={2}
        maxLength={DOCUMENT_LIMITS.maxText}
        value={business.address}
        onChange={(e) =>
          onChange({ ...business, address: e.currentTarget.value })
        }
      />
    </Panel>
  );
}

/** One form: its paper, what it shows, its own text and every word on it. */
export function FormFields<K extends DocumentKind>({
  kind,
  form,
  onChange,
}: {
  kind: K;
  form: DocumentForm<K>;
  onChange: (form: DocumentForm<K>) => void;
}) {
  const words: Record<string, string> = DOCUMENT_WORDS[kind];
  const parts: Record<string, readonly [string, boolean]> =
    DOCUMENT_PARTS[kind];
  const ownWords: Partial<Record<string, string>> = form.words;
  const ownParts: Partial<Record<string, boolean>> = form.parts;
  return (
    <>
      <Panel title={DOCUMENT_KIND_LABELS[kind]}>
        <SelectField
          label="Paper"
          name={`${kind}.paper`}
          value={form.paper}
          onChange={(e) =>
            onChange({ ...form, paper: e.currentTarget.value as Paper })
          }
          hint="Another paper can be chosen for one copy when printing"
        >
          {PAPER_KEYS.map((p) => (
            <option key={p} value={p}>
              {PAPERS[p].label}
            </option>
          ))}
        </SelectField>
        {'intro' in parts && (
          <TextAreaField
            label={parts['intro']![0]}
            name={`${kind}.intro`}
            rows={3}
            maxLength={DOCUMENT_LIMITS.maxText}
            value={form.intro}
            onChange={(e) =>
              onChange({ ...form, intro: e.currentTarget.value })
            }
          />
        )}
        <TextAreaField
          label="Words at the bottom (thanks, conditions, returns)"
          name={`${kind}.footer`}
          rows={4}
          maxLength={DOCUMENT_LIMITS.maxText}
          value={form.footer}
          onChange={(e) => onChange({ ...form, footer: e.currentTarget.value })}
        />
      </Panel>
      <Panel title="What it shows">
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(parts).map(([key, [label, standard]]) => (
            <CheckboxField
              key={key}
              label={label}
              name={`${kind}.parts.${key}`}
              checked={ownParts[key] ?? standard}
              onChange={(e) =>
                onChange({
                  ...form,
                  parts: { ...form.parts, [key]: e.currentTarget.checked },
                })
              }
            />
          ))}
        </div>
      </Panel>
      <Panel
        title="Every word on it"
        fold={{
          open: false,
          holds: 'change or translate any of them',
        }}
      >
        <p className="text-sm text-text-muted">
          An empty box prints the standard word shown in it.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {Object.entries(words).map(([key, standard]) => (
            <Field
              key={key}
              label={standard}
              name={`${kind}.words.${key}`}
              dir="auto"
              maxLength={DOCUMENT_LIMITS.maxLabel}
              placeholder={standard}
              value={ownWords[key] ?? ''}
              onChange={(e) => {
                const next: Partial<Record<string, string>> = {
                  ...form.words,
                  [key]: e.currentTarget.value,
                };
                if (!e.currentTarget.value) delete next[key];
                onChange({ ...form, words: next as DocumentForm<K>['words'] });
              }}
            />
          ))}
        </div>
      </Panel>
    </>
  );
}
