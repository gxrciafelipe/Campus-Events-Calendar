import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Field } from '../../components/ui';
import { AdminDialog } from './AdminDialog';
import { ColorSwatchPicker } from './ColorSwatchPicker';
import {
  DEFAULT_COLOR_KEY,
  ORGANIZATION_LABEL_MAX,
  ORGANIZATION_NAME_MAX,
  validateOrganization,
} from './organizationSchema';
import type { OrganizationFieldErrors } from './organizationSchema';
import { useCreateOrganization, useUpdateOrganization } from './queries';
import type { AdminOrganization } from './types';

interface OrganizationFormProps {
  /** The organization to edit. Leave out to create one. */
  organization?: AdminOrganization;
  onClose: () => void;
}

const DUPLICATE_NAME = 'Another organization already has this name.';

/** The create and edit dialog: name, label and color. Mounted means open. */
export function OrganizationForm({ organization, onClose }: OrganizationFormProps) {
  const create = useCreateOrganization();
  const update = useUpdateOrganization();
  const mutation = organization ? update : create;

  const [name, setName] = useState(organization?.name ?? '');
  const [label, setLabel] = useState(organization?.label ?? '');
  const [colorKey, setColorKey] = useState<string>(organization?.color_key ?? DEFAULT_COLOR_KEY);
  const [errors, setErrors] = useState<OrganizationFieldErrors>({});

  const serverError = mutation.error;
  const nameError =
    errors.name ?? (serverError?.kind === 'duplicate-name' ? DUPLICATE_NAME : undefined);
  const formError =
    serverError && serverError.kind !== 'duplicate-name'
      ? serverError.kind === 'permission'
        ? "You don't have permission to do that."
        : "Couldn't save the organization. Try again."
      : undefined;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const result = validateOrganization({ name, label, color_key: colorKey });
    setErrors(result.ok ? {} : result.errors);
    if (!result.ok) return;
    const onSuccess = () => onClose();
    if (organization) {
      update.mutate({ id: organization.id, values: result.value }, { onSuccess });
    } else {
      create.mutate(result.value, { onSuccess });
    }
  }

  return (
    <AdminDialog
      title={organization ? 'Edit organization' : 'New organization'}
      description="The label is what people see on that organization's events."
      onClose={onClose}
    >
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field
          label="Name"
          value={name}
          maxLength={ORGANIZATION_NAME_MAX}
          autoComplete="off"
          error={nameError}
          onChange={(event) => {
            setName(event.target.value);
            setErrors((current) => ({ ...current, name: undefined }));
            mutation.reset();
          }}
        />
        <Field
          label="Label"
          value={label}
          maxLength={ORGANIZATION_LABEL_MAX}
          autoComplete="off"
          error={errors.label}
          onChange={(event) => {
            setLabel(event.target.value);
            setErrors((current) => ({ ...current, label: undefined }));
          }}
        />
        <ColorSwatchPicker value={colorKey} onChange={setColorKey} error={errors.color_key} />
        {formError ? (
          <p role="alert" className="text-secondary text-danger">
            {formError}
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {organization ? 'Save changes' : 'Create organization'}
          </Button>
        </div>
      </form>
    </AdminDialog>
  );
}
