import { PiecePartDto } from '@forgea/validation';
import { checked, save, text } from '~/features/admin/staff.server';
import type { ApiClient } from '~/lib/api-client.server';

/** A part of a studio piece moved along its line (or failed), from wherever its line shows. */
export function movePart(api: ApiClient, form: FormData) {
  return save(
    PiecePartDto,
    {
      part: text(form, 'part'),
      status: text(form, 'status'),
      doneOn: text(form, 'doneOn'),
      recorded: checked(form, 'recorded'),
      progressPercent: text(form, 'progressPercent'),
    },
    (dto) =>
      api.patch(
        `/pieces/${encodeURIComponent(text(form, 'pieceId') ?? '')}/parts`,
        dto,
      ),
  );
}
