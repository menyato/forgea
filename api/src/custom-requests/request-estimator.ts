import { BadRequestException, Injectable } from '@nestjs/common';
import {
  estimatePrint,
  priceRange,
  type QuoteAdjustments,
  type QuoteBreakdown,
  type UnitCostInput,
} from '@forgea/pricing';
import {
  type PrintFile,
  type RequestEstimate,
  type SizeCm,
} from '@forgea/types';
import { ModelFileInfoService } from '../products/model-file-info.js';
import { PricingService } from '../pricing/pricing.service.js';
import { PrintFilePricing } from '../stock/print-file-price.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import {
  ModelOptimizer,
  ModelRefusedError,
} from '../uploads/model-optimizer.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { CustomRequestsRepository } from './custom-requests.repository.js';
import { clientColoursOn } from '../stock/client-colours.js';

/**
 * The instant price for a customer's 3D model. The server measures the stored file itself
 * (never numbers from the browser) and prices it as the shop prices a product: the same cost
 * settings and profit, and each of a 3MF's colours at the filament on the shelf the shop would
 * print it from (that material, the same name, else the closest colour). Customers see a range
 * around that price (the owner's spread); a sliced 3MF's own grams and time make the price itself
 * the quote when sliced files are quoted at once. Other files are quoted by hand.
 */
/**
 * A sliced file prints lighter than the volume guess (thin walls, little infill), never by
 * this much: under half of it, the file's own numbers are not believed.
 */
const SLICED_FLOOR = 0.5;

@Injectable()
export class RequestEstimator {
  constructor(
    private readonly uploads: UploadsService,
    private readonly pricing: PricingService,
    private readonly settings: StoreSettingsService,
    private readonly requests: CustomRequestsRepository,
    private readonly optimizer: ModelOptimizer,
    private readonly files: ModelFileInfoService,
    private readonly filePricing: PrintFilePricing,
  ) {}

  /**
   * A stored file never changes, so each one is measured once (a big STL takes a second and
   * real memory to read); null when it can't be read or is too big to measure.
   */
  private readonly volumes = new Map<string, number | null>();

  private async volumeOf(key: string): Promise<number | null> {
    if (this.volumes.has(key)) return this.volumes.get(key)!;
    // Measured in the 3D worker, off the main thread (a big STL takes real CPU and memory). A
    // refused file is remembered as unmeasurable; a busy queue just gives no estimate now.
    let volume: number | null;
    try {
      volume = await this.optimizer.volume(() => this.uploads.read(key));
    } catch (error) {
      if (!(error instanceof ModelRefusedError)) return null;
      volume = null;
    }
    // Bounded: the oldest measurement goes first.
    if (this.volumes.size >= 500) {
      this.volumes.delete(this.volumes.keys().next().value!);
    }
    this.volumes.set(key, volume);
    return volume;
  }

  async estimate(
    file: { key: string; mimeType: string },
    materialId: string | null,
    quantity: number,
    clientColours: readonly string[] = [],
  ): Promise<RequestEstimate | null> {
    return (await this.assess(file, materialId, quantity, clientColours))
      .estimate;
  }

  /**
   * The estimate, and for a 3MF what one piece takes (kept with the request, for stock), with
   * the colours the customer sends themselves (`clientColours`) marked and not charged.
   */
  async assess(
    file: { key: string; mimeType: string },
    materialId: string | null,
    quantity: number,
    clientColours: readonly string[] = [],
  ): Promise<{
    estimate: RequestEstimate | null;
    printFile: PrintFile | null;
  }> {
    if (file.mimeType === 'model/3mf') {
      return this.threeMf(file.key, materialId, quantity, clientColours);
    }
    return {
      estimate: await this.stl(file, materialId, quantity),
      printFile: null,
    };
  }

  private async threeMf(
    key: string,
    materialId: string | null,
    quantity: number,
    clientColours: readonly string[],
  ): Promise<{
    estimate: RequestEstimate | null;
    printFile: PrintFile | null;
  }> {
    const material = await this.requests.materialFor(materialId);
    if (!material) {
      throw new BadRequestException('That material is not available');
    }
    const { requests: rules } = await this.settings.get();
    let read: PrintFile;
    try {
      read = await this.files.printFile(
        key,
        material.id,
        rules.estimateSolidityPercent,
      );
    } catch (error) {
      // A 3MF we can't read is still a valid request: the studio prices it by hand.
      if (error instanceof BadRequestException) {
        return { estimate: null, printFile: null };
      }
      throw error;
    }
    // Their own filament costs them nothing here: only the printing is charged.
    const printFile = clientColoursOn(read, clientColours);
    const unitPrice = await this.pricing.shopPrice(
      await this.costInput(printFile, material),
    );
    const cents = Math.round(Number(unitPrice) * 100) * quantity;
    const total = (cents / 100).toFixed(2);
    // A customer's file says what it likes about itself: its numbers price it at once only
    // when the model inside bears them out. Otherwise the studio quotes it by hand.
    const exact =
      printFile.sliced &&
      (await this.borneOut(printFile, rules.estimateSolidityPercent));
    return {
      estimate: {
        ...priceRange(total, rules.estimateSpreadPercent),
        price: total,
        exact,
        grams: printFile.grams,
        printHours: printFile.printHours,
        material: { code: material.code, name: material.name },
        colours: printFile.colours,
        size: await this.sizeOf(
          key,
          material.id,
          rules.estimateSolidityPercent,
        ),
      },
      printFile,
    };
  }

  /**
   * The studio's own 3MF for a request (its design, e.g. sliced for the studio's printer): what
   * one piece takes, in the request's material. Null when it can't be read (it stays a preview).
   */
  async designPrintFile(
    key: string,
    materialId: string | null,
  ): Promise<PrintFile | null> {
    const material = await this.requests.materialFor(materialId);
    if (!material) return null;
    const { requests: rules } = await this.settings.get();
    try {
      return await this.files.printFile(
        key,
        material.id,
        rules.estimateSolidityPercent,
      );
    } catch (error) {
      if (error instanceof BadRequestException) return null;
      throw error;
    }
  }

  /**
   * The request priced by the shop's rules from a file's figures, for all its pieces, with the
   * owner's lines switched off and costs added (`quoteWith`).
   */
  async price(
    printFile: PrintFile,
    pieces: number,
    adjustments: QuoteAdjustments,
  ): Promise<QuoteBreakdown> {
    const material = await this.requests.materialFor(printFile.materialId);
    if (!material) {
      throw new BadRequestException('That material is not available');
    }
    return this.pricing.quote(
      await this.costInput(printFile, material),
      pieces,
      adjustments,
    );
  }

  /**
   * One piece of a 3MF to price: its grams and time, each colour at the reel that prints it, as
   * the shop prices a product made from it (`PrintFilePricing`, the quotation lines' too).
   */
  private async costInput(
    printFile: PrintFile,
    material: { code: string; pricePerGram: { toString(): string } },
  ): Promise<UnitCostInput> {
    const pricePerGram = await this.filePricing.pricePerGram(
      printFile,
      material,
    );
    return {
      grams: printFile.grams,
      printHours: printFile.printHours,
      pricePerGram,
      // A sliced file's grams hold its purge, prime tower and supports already.
      wasteIncluded: printFile.sliced,
    };
  }

  /**
   * Whether a sliced file's grams and hours are each at least `SLICED_FLOOR` of what the
   * shapes in it would be estimated at from their volume (a price would hide a forged
   * weight behind the labour and packaging every piece carries). A file with no shapes to
   * measure is not.
   */
  private async borneOut(
    printFile: PrintFile,
    solidityPercent: number,
  ): Promise<boolean> {
    const mesh = await this.files.meshEstimate(
      printFile.fileKey,
      printFile.materialId,
      solidityPercent,
    );
    return (
      mesh !== null &&
      Number(printFile.grams) >= Number(mesh.grams) * SLICED_FLOOR &&
      Number(printFile.printHours) >= Number(mesh.printHours) * SLICED_FLOOR
    );
  }

  private async stl(
    file: { key: string; mimeType: string },
    materialId: string | null,
    quantity: number,
  ): Promise<RequestEstimate | null> {
    if (file.mimeType !== 'model/stl') return null;
    const material = await this.requests.materialFor(materialId);
    if (!material) {
      throw new BadRequestException('That material is not available');
    }
    const volumeMm3 = await this.volumeOf(file.key);
    // An STL we can't read is still a valid request: the studio prices it by hand.
    if (volumeMm3 === null) return null;
    const { requests: rules } = await this.settings.get();
    const print = estimatePrint({
      volumeMm3,
      densityGPerCm3: material.densityGPerCm3.toString(),
      solidityPercent: rules.estimateSolidityPercent,
      gramsPerHour: material.gramsPerHour.toString(),
    });
    const unitPrice = await this.pricing.shopPrice({
      grams: print.grams,
      printHours: print.printHours,
      pricePerGram: material.pricePerGram.toString(),
    });
    // Whole cents, so multiplying by the quantity never drifts.
    const cents = Math.round(Number(unitPrice) * 100) * quantity;
    const total = (cents / 100).toFixed(2);
    return {
      ...priceRange(total, rules.estimateSpreadPercent),
      price: total,
      exact: false,
      grams: print.grams,
      printHours: print.printHours,
      material: { code: material.code, name: material.name },
      colours: [],
      size: await this.sizeOf(
        file.key,
        material.id,
        rules.estimateSolidityPercent,
      ),
    };
  }

  /** The model's measurements, for the customer to check (null: the file says none). */
  private async sizeOf(
    key: string,
    materialId: string,
    solidityPercent: number,
  ): Promise<SizeCm | null> {
    try {
      return (await this.files.measure(key, materialId, solidityPercent)).size;
    } catch (error) {
      if (error instanceof BadRequestException) return null;
      throw error;
    }
  }
}
