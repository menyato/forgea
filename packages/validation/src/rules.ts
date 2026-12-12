import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  type ValidationOptions,
} from 'class-validator';
import { Trim } from './email.js';

/**
 * Several decorators as one, for rules more than one field shares. They apply exactly as if
 * stacked above the field in this order (the last first, as TypeScript applies them), so a
 * form shows the same first message.
 */
export function rules(...decorators: PropertyDecorator[]): PropertyDecorator {
  return (target, key) => {
    for (const decorator of [...decorators].reverse()) decorator(target, key);
  };
}

/** Text a form may leave out: trimmed, at most `max` characters. */
export const OptionalText = (max: number, options?: ValidationOptions) =>
  rules(IsOptional(), Trim(), IsString(), MaxLength(max, options));

const percent = { message: 'Enter a percentage, e.g. 40' };

/** How far a failed print got before it failed (1 to 100 %), when it is said. */
export const ProgressPercent = () =>
  rules(
    IsOptional(),
    Type(() => Number),
    IsInt(percent),
    Min(1, percent),
    Max(100, percent),
  );
