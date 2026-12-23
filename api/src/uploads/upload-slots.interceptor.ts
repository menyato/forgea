import { WaitingLine } from '@forgea/types';
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  ServiceUnavailableException,
} from '@nestjs/common';
import { finalize, type Observable } from 'rxjs';

/**
 * Uploads read at the same time, at most 3: each is held in memory while it arrives. When many
 * people send at once the others wait up to 20 seconds, their files not read yet.
 */
const uploads = new WaitingLine(3, 40, 20_000);

/**
 * Put it BEFORE the FileInterceptor in `@UseInterceptors(UploadSlots, FileInterceptor(…))`:
 * an upload beyond the limit waits before its body is read, so a burst of large uploads can't
 * fill the server's memory. One whose turn doesn't come is told "busy, try again".
 */
@Injectable()
export class UploadSlots implements NestInterceptor {
  async intercept(
    _: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const leave = await uploads.enter();
    if (!leave) {
      throw new ServiceUnavailableException(
        'Busy receiving other files. Try again in a moment.',
      );
    }
    return next.handle().pipe(finalize(leave));
  }
}
