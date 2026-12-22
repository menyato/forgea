// class-transformer's @Type reads decorator metadata while these classes are defined,
// so the polyfill must load first — here, for every consumer, whatever its import order.
import 'reflect-metadata';
export * from './constants.js';
export { normalizeEmail, NormalizeEmail, Trim } from './email.js';
export {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  UpdateProfileDto,
  CustomerDetailsDto,
  ConfirmEmailDto,
  ResendEmailCodeDto,
} from './auth.dto.js';
export { CreateLeadDto } from './leads.dto.js';
export { SaveFreeOfferDto } from './offers.dto.js';
export {
  FlatPlaceDto,
  LightChoiceDto,
  LightLogoPanelDto,
  LightPicturePanelDto,
  ProductLightDto,
} from './light.dto.js';
export { SaveShowcaseItemDto, ShowcaseModelDto } from './showcase.dto.js';
export { AddCurrencyDto, SetExchangeRateDto } from './currency.dto.js';
export {
  AuditLogListQuery,
  CursorPageQuery,
  OrderListQuery,
  PrintJobListQuery,
  ProductListQuery,
} from './pagination.dto.js';
export {
  AcceptQuoteDto,
  AddCartItemDto,
  CheckoutDto,
  UpdateCartItemDto,
} from './checkout.dto.js';
export {
  ChangeOrderStatusDto,
  OrderCourierDto,
  SaveOrderFilamentsDto,
  MyOrdersQuery,
  RemoveTestOrderDto,
} from './orders.dto.js';
export { PayExpenseDto, SaveExpenseDto } from './expenses.dto.js';
export {
  AddOrderCostDto,
  GiveDiscountDto,
  GiveShareDto,
  MovePartsDto,
  PaySharesDto,
  ReceiveMoneyDto,
  ReceivePartsDto,
  SavePartDto,
  SavePersonDto,
} from './people.dto.js';
export { DeliveryAreasDto, UpdateStoreSettingsDto } from './settings.dto.js';
export {
  AddTeamMemberDto,
  BulkDiscountTierDto,
  CloseCustomRequestDto,
  CreateCustomRequestDto,
  CreatePrintJobDto,
  SavePrinterDto,
  CustomRequestListQuery,
  EstimateRequestDto,
  QuoteCustomRequestDto,
  RequestPriceDto,
  ApplyThemeDto,
  SaveNamedThemeDto,
  SaveRolePermissionsDto,
  SaveSiteThemeDto,
  SaveTeamAccessDto,
  SetHomePlateDto,
  UpdatePricingSettingsDto,
  UpdatePrintJobDto,
  UpdateQuotationEmailDto,
  UpdateRequestSettingsDto,
  OrderRulesDto,
  UpdateTeamMemberDto,
  UserListQuery,
} from './dashboard.dto.js';
export {
  OptionSelectionDto,
  ModelInfoDto,
  PricePreviewDto,
  ProductColourDto,
  ProductFamilyDto,
  ProductPrintFileDto,
  PrintFilesDto,
  ReadPartsDto,
  ProductOptionConfigDto,
  ProductPriceDto,
  ProductSizeDto,
  SaveCategoryDto,
  SaveMaterialDto,
  SaveOptionGroupDto,
  SaveOptionValueDto,
  SaveProductDto,
} from './catalog.dto.js';
export {
  AddActivityDto,
  AddNoteDto,
  TodoQuery,
  BackupKeepDto,
  RestoreBackupDto,
  CustomerEmailQuery,
  MergeCustomersDto,
  CustomerListQuery,
  AcceptQuotationDto,
  DeclineQuotationDto,
  EntryListQuery,
  InvoiceListQuery,
  LEAD_STATES,
  LeadListQuery,
  LoseLeadDto,
  ManualEntryDto,
  ManualLineDto,
  MoveLeadDto,
  QuotationLineDto,
  QuotationListQuery,
  RecordPaymentDto,
  CreateInvoiceDto,
  InvoiceDatesDto,
  ReportPeriodQuery,
  SaveAccountDto,
  SaveLeadDto,
  SaveLeadStageDto,
  SaveLostReasonDto,
  QuotationPrintFileDto,
  SaveQuotationDto,
  LinkedQuotationsQuery,
  LinkQuotationDto,
  UpdateAccountingSettingsDto,
} from './back-office.dto.js';
export { PeriodQuery } from './insights.dto.js';
export {
  AddReadyPiecesDto,
  CountReadyPiecesDto,
  PURCHASE_PAID_FROM,
  type PurchasePaidFrom,
  ReceiveSpoolsDto,
  RecordStockMovementDto,
  SaveStockItemDto,
  CreateStockItemDto,
  StockCountDto,
  MoveStockMovementDto,
  StockSweepDto,
  StockSweepLineDto,
  VendorPurchaseDto,
  StockMovementListQuery,
  StudioPrintDto,
  TakeReadyPiecesDto,
} from './stock.dto.js';
export {
  DesignLetterDto,
  ProductTextDto,
  SaveFontDto,
  TEXT_MAX_CHARS,
  DesignMeasurementDto,
  DesignSlotDto,
  NewLogoDto,
  SlotChoiceDto,
  SlotPlacementDto,
  TextDesignDto,
  UpdateFontDto,
  UpdateLogoDto,
} from './text-studio.dto.js';
export {
  FinishPieceDto,
  PieceListQuery,
  PiecePartDto,
  UpdatePieceDto,
} from './pieces.dto.js';
export { SaveDocumentSettingsDto } from './documents.dto.js';
