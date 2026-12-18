import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Button,
  ErrorState,
  Field,
  SelectField,
  Skeleton,
  TextAreaField,
} from '../../../components/ui';
import {
  campusInstant,
  defaultEventTimes,
  formatZoneName,
  oneHourLater,
  toDayKey,
  toTimeKey,
} from '../../../lib/dates';
import type { EventDetail } from '../types';
import { CancelEventDialog } from './CancelEventDialog';
import { DeleteEventDialog } from './DeleteEventDialog';
import {
  EVENT_DESCRIPTION_MAX,
  EVENT_LOCATION_MAX,
  EVENT_TITLE_MAX,
  validateEvent,
} from './eventSchema';
import type { EventFieldErrors } from './eventSchema';
import type { FlyerChange } from './flyerChange';
import { FlyerInput } from './FlyerInput';
import { HostPicker } from './HostPicker';
import { useCategories } from './queries';
import { saveErrorMessage } from './saveEvent';
import type { SaveIntent } from './saveEvent';
import { useSaveEvent } from './useSaveEvent';

export interface OrganizationOption {
  id: string;
  name: string;
}

interface EventFormProps {
  /** The organizations the person may create events for. An existing event's own organization is always offered too. Not needed with `fixedOrganization`. */
  organizations?: OrganizationOption[];
  /**
   * Pins the event to this organization: it is shown as text, not a choice, so the event cannot be
   * moved. Members of an organization get the form this way.
   */
  fixedOrganization?: OrganizationOption;
  /** Hosts ticked when creating an event (the creator, for a member). Ignored when editing. */
  defaultHostIds?: string[];
  /** Replaces "You don't have permission to do that." when the database refuses a write. */
  permissionMessage?: string;
  /** The event to edit. Leave out to create one. */
  event?: EventDetail;
  /** Shows "Delete permanently". The database only lets an admin delete, whatever this says. */
  canDelete?: boolean;
  /** Carried over from a save that stopped midway, so it stays visible after the page moves on. */
  notice?: string;
  /** The event was saved, cancelled or deleted: leave the form. */
  onDone: () => void;
  /** A new event was created but the rest of the save failed. The caller moves to editing it. */
  onPartialCreate: (eventId: string, message: string) => void;
}

/** The create and edit form for an event, in campus time. Mount it fresh for each event. */
export function EventForm({
  organizations = [],
  fixedOrganization,
  defaultHostIds = [],
  permissionMessage,
  event,
  canDelete = false,
  notice,
  onDone,
  onPartialCreate,
}: EventFormProps) {
  const categories = useCategories();
  const save = useSaveEvent();
  const formRef = useRef<HTMLFormElement>(null);

  const [initial] = useState(() => {
    if (event) {
      const start = new Date(event.starts_at);
      return {
        date: toDayKey(start),
        start: toTimeKey(start),
        end: toTimeKey(new Date(event.ends_at)),
      };
    }
    return defaultEventTimes();
  });

  const [organizationId, setOrganizationId] = useState(
    event?.organization_id ?? fixedOrganization?.id ?? '',
  );
  const [title, setTitle] = useState(event?.title ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [categoryId, setCategoryId] = useState(event?.category_id ?? '');
  const [date, setDate] = useState(initial.date);
  const [startTime, setStartTime] = useState(initial.start);
  const [endTime, setEndTime] = useState(initial.end);
  // Until the end is typed, it follows the start, one hour later.
  const [endTyped, setEndTyped] = useState(event !== undefined);
  const [location, setLocation] = useState(event?.location ?? '');
  const [hostIds, setHostIds] = useState<string[]>(
    event?.hosts.map((host) => host.user_id) ?? defaultHostIds,
  );
  const [flyer, setFlyer] = useState<FlyerChange>({ kind: 'keep' });

  const [errors, setErrors] = useState<EventFieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SaveIntent | null>(null);
  const [dialog, setDialog] = useState<'cancel' | 'delete' | null>(null);
  const [invalidCount, setInvalidCount] = useState(0);

  // Put the cursor on the first field that needs fixing.
  useEffect(() => {
    if (invalidCount === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [invalidCount]);

  const status = event?.status ?? 'draft';
  const offered = organizations.some(({ id }) => id === event?.organization_id)
    ? organizations
    : event
      ? [{ id: event.organization_id, name: event.organization.name }, ...organizations]
      : organizations;

  function clearError(field: keyof EventFieldErrors) {
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFailure(null);
  }

  function chooseOrganization(next: string) {
    setOrganizationId(next);
    // Hosts must belong to the organization, so the old ones no longer apply.
    setHostIds([]);
    clearError('organization_id');
    clearError('host_ids');
  }

  function changeStart(next: string) {
    setStartTime(next);
    if (!endTyped) setEndTime(oneHourLater(next));
    clearError('start_time');
    clearError('end_time');
  }

  function submit(intent: SaveIntent) {
    if (save.isPending) return;
    setFailure(null);
    const publishing = intent === 'publish' || (intent === 'keep' && status === 'published');
    const result = validateEvent(
      {
        organization_id: organizationId,
        title,
        description,
        category_id: categoryId,
        date,
        start_time: startTime,
        end_time: endTime,
        location,
        host_ids: hostIds,
      },
      { requireHost: publishing },
    );
    setErrors(result.ok ? {} : result.errors);
    if (!result.ok) {
      setInvalidCount((count) => count + 1);
      return;
    }

    setSubmitted(intent);
    save.mutate(
      {
        eventId: event?.id ?? null,
        content: result.value.content,
        hostIds: result.value.host_ids,
        intent,
        flyer,
      },
      {
        onSuccess: onDone,
        onError: (error) => {
          const message = saveErrorMessage(error, permissionMessage);
          if (error.createdEventId !== null) onPartialCreate(error.createdEventId, message);
          else setFailure(message);
        },
      },
    );
  }

  if (categories.isPending) {
    return (
      <div role="status" aria-label="Loading form" aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }
  if (categories.isError) {
    return (
      <ErrorState
        message="Couldn't load the categories."
        onRetry={() => {
          void categories.refetch();
        }}
      />
    );
  }

  const zoneName = formatZoneName(campusInstant(date, '12:00') ?? undefined);
  const message = failure ?? notice;
  const savedFlyer =
    event?.flyer_path && event.flyer_width && event.flyer_height
      ? { path: event.flyer_path, width: event.flyer_width, height: event.flyer_height }
      : null;
  const sameOrganization = event !== undefined && organizationId === event.organization_id;
  const primary = (intent: SaveIntent) => save.isPending && submitted === intent;

  return (
    <>
      <form
        ref={formRef}
        noValidate
        // Neither button submits, so Enter in a field never publishes by accident.
        onSubmit={(submittedEvent: FormEvent<HTMLFormElement>) => submittedEvent.preventDefault()}
        className="flex flex-col gap-6"
      >
        {message ? (
          <p role="alert" className="text-body text-danger text-pretty">
            {message}
          </p>
        ) : null}

        <div className="flex flex-col gap-4">
          {fixedOrganization ? (
            <div className="flex flex-col gap-1">
              <span className="text-secondary font-medium text-text">Organization</span>
              <p className="text-body break-words">{fixedOrganization.name}</p>
            </div>
          ) : (
            <SelectField
              label="Organization"
              value={organizationId}
              error={errors.organization_id}
              onChange={(change) => chooseOrganization(change.target.value)}
            >
              <option value="">Choose an organization</option>
              {offered.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </SelectField>
          )}
          <Field
            label="Title"
            value={title}
            maxLength={EVENT_TITLE_MAX}
            autoComplete="off"
            error={errors.title}
            onChange={(change) => {
              setTitle(change.target.value);
              clearError('title');
            }}
          />
          <TextAreaField
            label="Description"
            value={description}
            maxLength={EVENT_DESCRIPTION_MAX}
            error={errors.description}
            onChange={(change) => {
              setDescription(change.target.value);
              clearError('description');
            }}
          />
          <SelectField
            label="Category"
            value={categoryId}
            error={errors.category_id}
            onChange={(change) => {
              setCategoryId(change.target.value);
              clearError('category_id');
            }}
          >
            <option value="">Choose a category</option>
            {categories.data.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-4 md:flex-row">
            <Field
              label="Date"
              type="date"
              value={date}
              error={errors.date}
              className="md:flex-1"
              onChange={(change) => {
                setDate(change.target.value);
                clearError('date');
                clearError('end_time');
              }}
            />
            <Field
              label="Start time"
              type="time"
              value={startTime}
              error={errors.start_time}
              className="md:flex-1"
              onChange={(change) => changeStart(change.target.value)}
            />
            <Field
              label="End time"
              type="time"
              value={endTime}
              error={errors.end_time}
              className="md:flex-1"
              onChange={(change) => {
                setEndTime(change.target.value);
                setEndTyped(true);
                clearError('end_time');
              }}
            />
          </div>
          <p className="text-secondary text-text-muted">
            Times are in {zoneName}, the campus time zone.
          </p>
        </div>

        <Field
          label="Place"
          value={location}
          maxLength={EVENT_LOCATION_MAX}
          autoComplete="off"
          error={errors.location}
          onChange={(change) => {
            setLocation(change.target.value);
            clearError('location');
          }}
        />

        <FlyerInput
          saved={savedFlyer}
          change={flyer}
          uploading={save.isPending && flyer.kind === 'replace'}
          disabled={save.isPending}
          onChange={setFlyer}
        />

        <HostPicker
          organizationId={organizationId}
          selected={hostIds}
          current={sameOrganization ? event.hosts : []}
          error={errors.host_ids}
          onChange={(next) => {
            setHostIds(next);
            clearError('host_ids');
          }}
        />

        <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          {status === 'draft' ? (
            <>
              <Button
                variant="secondary"
                disabled={save.isPending && submitted !== 'draft'}
                loading={primary('draft')}
                onClick={() => submit('draft')}
              >
                Save draft
              </Button>
              <Button
                disabled={save.isPending && submitted !== 'publish'}
                loading={primary('publish')}
                onClick={() => submit('publish')}
              >
                Publish
              </Button>
            </>
          ) : (
            <Button loading={primary('keep')} onClick={() => submit('keep')}>
              Save changes
            </Button>
          )}
        </div>

        {event ? (
          <div className="flex flex-wrap gap-2">
            {status === 'published' ? (
              <Button variant="quiet" onClick={() => setDialog('cancel')}>
                Cancel event
              </Button>
            ) : null}
            {canDelete ? (
              <Button variant="quiet" onClick={() => setDialog('delete')}>
                Delete permanently
              </Button>
            ) : null}
          </div>
        ) : null}
      </form>

      {event && dialog === 'cancel' ? (
        <CancelEventDialog
          event={event}
          permissionMessage={permissionMessage}
          onCancelled={onDone}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {event && dialog === 'delete' ? (
        <DeleteEventDialog event={event} onDeleted={onDone} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}
