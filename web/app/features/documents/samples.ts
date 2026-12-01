import type {
  DocumentSettings,
  Printable,
  PrintDelivery,
  PrintInvoice,
  PrintReceipt,
  StoreSettings,
} from '@forgea/types';

/** An example order, so a form is seen as it prints while it is being set up. */
const customer = {
  name: 'Example customer',
  email: 'customer@example.com',
  phone: '+961 70 000 000',
  address: 'Example street, building 4, Beirut',
};
const lines = [
  {
    name: 'Graduation trophy',
    details: ['Name: “Example” in Gold silk', 'Your logo: Cedar in Gold silk'],
    includes: ['4 × M3 screw', '1 × Gift box'],
    quantity: 1,
    unitPrice: '25.00',
    total: '25.00',
  },
  {
    name: 'Name keychain',
    details: ['“Example” in White on Black'],
    includes: [],
    quantity: 10,
    unitPrice: '4.00',
    total: '40.00',
  },
];
const charges = [{ label: 'Delivery', amount: '4.00' }];

type Samples = {
  INVOICE: Printable<PrintInvoice>;
  RECEIPT: Printable<PrintReceipt>;
  DELIVERY: Printable<PrintDelivery>;
  LABEL: Printable<PrintDelivery>;
};

export function samples(
  settings: DocumentSettings,
  store: StoreSettings | null,
  today: string,
): Samples {
  const common = {
    settings,
    store: {
      phone: store?.whatsappPhone ?? '',
      transferPhone: store?.transferPhone ?? '',
      transferInstructions: store?.transferInstructions ?? null,
    },
  };
  const delivery: PrintDelivery = {
    orderNumber: 'FG-2026-0000',
    date: today,
    orderedOn: today,
    customer,
    delivery: true,
    rush: false,
    notes: 'Call before you arrive, second floor.',
    paymentMethod: 'COD',
    lines,
    charges,
    total: '69.00',
    pieces: 11,
    collect: '35.00',
    collectState: 'COLLECT',
    keeps: '5.00',
    toStudio: '30.00',
    collectInCurrency: null,
  };
  return {
    INVOICE: {
      ...common,
      document: {
        type: 'FINAL',
        number: 'INV/2026/00000',
        date: today,
        dueDate: today,
        orderNumber: delivery.orderNumber,
        credits: null,
        paymentMethod: 'COD',
        customer,
        lines,
        extras: [],
        charges,
        deposit: null,
        taxes: [],
        total: '69.00',
        discount: '0.00',
        paid: '34.00',
        balance: '35.00',
        currency: null,
      },
    },
    RECEIPT: {
      ...common,
      document: {
        type: 'PAYMENT',
        number: 'CSH/2026/00000',
        date: today,
        method: 'CASH',
        amount: '34.00',
        customer,
        orderNumber: delivery.orderNumber,
        documents: ['INV/2026/00000'],
        balance: '35.00',
      },
    },
    DELIVERY: { ...common, document: delivery },
    LABEL: { ...common, document: delivery },
  };
}
