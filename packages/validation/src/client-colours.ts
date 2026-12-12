import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { STOCK_COLOUR_MAX_LENGTH } from './constants.js';
import { rules } from './rules.js';

/**
 * The colours of a 3D file the client sends themselves, by their names in the file (not
 * charged, and stock gives none of them): a quotation line's, a request's price. The API checks
 * each is one of the file's.
 */
export const ClientColours = () =>
  rules(
    IsOptional(),
    IsArray(),
    ArrayMaxSize(32),
    ArrayUnique(),
    IsString({ each: true }),
    MaxLength(STOCK_COLOUR_MAX_LENGTH, { each: true }),
  );
