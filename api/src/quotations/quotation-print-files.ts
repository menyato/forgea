import { BadRequestException, Injectable } from '@nestjs/common';
import {
  clientColourNames,
  type PrintFile,
  type QuotationPrintFileView,
} from '@forgea/types';
import { keptPrice, quoteAdjustments } from '../custom-requests/kept-price.js';
import { PrismaService } from '../database/prisma.service.js';
import { UploadPurpose } from '../generated/prisma/enums.js';
import { PricingService } from '../pricing/pricing.service.js';
import { ModelFileInfoService } from '../products/model-file-info.js';
import { clientColoursOn } from '../stock/client-colours.js';
import { PrintFilePricing } from '../stock/print-file-price.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import { UploadsService } from '../uploads/uploads.service.js';

/**
 * A quotation line made from a 3MF the team uploaded: what one piece takes (read by the API
 * from the file, never numbers from the browser), its size, and what it sells at in the shop's
 * pricing. The line keeps the file and its grams per colour; its order takes them from stock.
 */
@Injectable()
export class QuotationPrintFiles {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
    private readonly files: ModelFileInfoService,
    private readonly pricing: PricingService,
    private readonly store: StoreSettingsService,
    private readonly filePricing: PrintFilePricing,
  ) {}

  /**
   * The file read for the dashboard: the line's numbers and a price to start from, the shop's,
   * or for the file that priced its custom request, the price the owner kept there (its lines
   * off, costs added and profit, in whichever material the line is read in). The colours the
   * client sends themselves (`clientColours`; none given: those the kept price says) are marked
   * on the file and cost nothing.
   */
  async read(
    key: string,
    materialId: string | undefined,
    customRequestId: string | null = null,
    clientColours?: readonly string[],
  ): Promise<QuotationPrintFileView> {
    const [materials, request] = await Promise.all([
      this.prisma.material.findMany({
        where: { active: true },
        select: { id: true, code: true, name: true, pricePerGram: true },
        orderBy: { pricePerGram: 'asc' },
      }),
      customRequestId
        ? this.prisma.customRequest.findUnique({
            where: { id: customRequestId },
            select: {
              materialId: true,
              quantity: true,
              pricing: true,
              printFile: true,
            },
          })
        : null,
    ]);
    // A request's file starts in the material the customer asked for, as its own price does.
    const wanted = materialId ?? request?.materialId ?? undefined;
    const material = wanted
      ? materials.find((m) => m.id === wanted)
      : materials[0];
    if (!material) throw new BadRequestException('Choose a material');
    await this.requireFile(key, customRequestId);
    const solidity = await this.solidity();
    const [info, read] = await Promise.all([
      this.files.measure(key, material.id, solidity),
      this.files.printFile(key, material.id, solidity),
    ]);
    const kept = keptPrice(request?.pricing);
    const keptHere = request && kept?.fileKey === key ? kept : null;
    // The request's file (theirs or our design) starts with the colours they said they send.
    const theirs = request?.printFile
      ? clientColourNames(request.printFile as unknown as PrintFile).filter(
          (name) => read.colours.some((c) => c.colour === name),
        )
      : [];
    const printFile = clientColoursOn(
      read,
      clientColours ?? keptHere?.adjustments.clientColours ?? theirs,
    );
    const piece = {
      grams: printFile.grams,
      printHours: printFile.printHours,
      // Each colour at the reel that prints it, as a product and a request's design are priced.
      pricePerGram: await this.filePricing.pricePerGram(printFile, material),
      // The slicer's grams hold its purge, prime tower and supports already.
      wasteIncluded: printFile.sliced,
    };
    const unitPrice =
      request && keptHere
        ? (
            await this.pricing.quote(
              piece,
              request.quantity,
              quoteAdjustments(keptHere.adjustments),
            )
          ).unitPrice
        : await this.pricing.shopPrice(piece);
    return {
      printFile,
      size: info.size,
      unitPrice,
      materials: [
        material,
        ...materials.filter((m) => m.id !== material.id),
      ].map((m) => ({ id: m.id, code: m.code, name: m.name })),
    };
  }

  /**
   * What a saved line keeps: read again from the file, so it is always the file's own, with the
   * colours the client sends marked (its order takes none of them from stock).
   */
  async forLine(
    key: string,
    materialId: string,
    customRequestId: string | null = null,
    clientColours: readonly string[] = [],
  ): Promise<PrintFile> {
    await this.requireFile(key, customRequestId);
    const printFile = await this.files.printFile(
      key,
      materialId,
      await this.solidity(),
    );
    return clientColoursOn(printFile, clientColours);
  }

  /** A file uploaded for a quotation, or one of the custom request it answers. */
  private async requireFile(
    key: string,
    customRequestId: string | null,
  ): Promise<void> {
    if (
      customRequestId &&
      (await this.prisma.customRequest.count({
        where: {
          id: customRequestId,
          OR: [{ fileKey: key }, { designPreviewKey: key }],
        },
      }))
    )
      return;
    await this.uploads.requireClean([key], UploadPurpose.QUOTATION_FILE);
  }

  /** Files never sliced are estimated as the shop estimates customers' files. */
  private async solidity(): Promise<number> {
    return (await this.store.get()).requests.estimateSolidityPercent;
  }
}
