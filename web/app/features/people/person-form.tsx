import { type PersonDetail, SHARE_BASES } from '@forgea/types';
import { useFetcher } from 'react-router';
import { Button } from '~/components/ui/button';
import {
  CheckboxField,
  Field,
  SelectField,
  TextAreaField,
} from '~/components/ui/field';
import { Panel, SaveStatus, ViewOnly } from '~/features/admin/admin-ui';
import { useCan } from '~/features/admin/access';
import type { SaveResult } from '~/features/admin/staff.server';

/** Someone who works with the studio, and the share suggested for them. */
export function PersonForm({ person }: { person: PersonDetail | null }) {
  const fetcher = useFetcher<SaveResult>();
  const errors = fetcher.data?.errors ?? {};
  return (
    <ViewOnly editable={useCan()('people.manage')}>
      <fetcher.Form method="post" className="grid grid-cols-1">
        <Panel title="The person">
          <input type="hidden" name="intent" value="save" />
          <Field
            label="Name"
            name="name"
            required
            defaultValue={person?.name}
            error={errors['name']}
          />
          <Field
            label="What they do (optional)"
            name="role"
            placeholder="e.g. Sales, delivery, design"
            defaultValue={person?.role}
            error={errors['role']}
          />
          <Field
            label="Phone (optional)"
            name="phone"
            type="tel"
            defaultValue={person?.phone ?? undefined}
            error={errors['phone']}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Their usual share, % (optional)"
              name="percent"
              inputMode="decimal"
              placeholder="e.g. 10"
              defaultValue={person?.percent ?? undefined}
              error={errors['percent']}
              hint="Suggested when you give them a share"
            />
            <SelectField
              label="Of"
              name="base"
              defaultValue={person?.base ?? 'GOODS'}
              error={errors['base']}
            >
              {Object.entries(SHARE_BASES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>
          <TextAreaField
            label="Note (optional)"
            name="note"
            rows={2}
            defaultValue={person?.note}
          />
          <CheckboxField
            label="Works with us"
            name="active"
            defaultChecked={person?.active ?? true}
            hint="Off: not offered for new shares; what they earned stays"
          />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={fetcher.state !== 'idle'}>
              {person ? 'Save' : 'Add them'}
            </Button>
            <SaveStatus state={fetcher.state} result={fetcher.data} />
          </div>
        </Panel>
      </fetcher.Form>
    </ViewOnly>
  );
}
