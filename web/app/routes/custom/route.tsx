export { unlessAsking as shouldRevalidate } from '~/lib/revalidate';
import { metaT, useT } from '~/features/language/use-t';
import type {
  CustomRequestView,
  ProductDetail,
  RequestEstimate,
  ShelfColour,
  ShowcaseView,
  UploadedFile,
} from '@forgea/types';
import { CreateCustomRequestDto, EstimateRequestDto } from '@forgea/validation';
import { REQUEST_QUANTITY_MAX } from '@forgea/validation/constants';
import { useCallback, useState } from 'react';
import {
  data,
  Form,
  Link,
  redirect,
  useNavigation,
  useRouteLoaderData,
} from 'react-router';
import { Busy } from '~/components/brand/busy';
import { PAGE_WIDTH } from '~/components/layout/page-width';
import { Button, buttonClass } from '~/components/ui/button';
import {
  CheckboxField,
  Field,
  FormAlert,
  SelectField,
  TextAreaField,
} from '~/components/ui/field';
import { signInFor } from '~/features/auth/sign-in-links.server';
import { WhatsAppLink } from '~/features/contact/whatsapp-link';
import { translatorOf } from '~/features/language/language.server';
import { likenessOf, likenessText } from '~/features/custom-requests/likeness';
import { seoMeta, siteOrigin } from '~/features/seo/seo';
import { text } from '~/features/admin/staff.server';
import { type FieldErrors, jsonField, validateForm } from '~/lib/forms.server';
import { apiContext } from '~/lib/request.server';
import { readUploadForm } from '~/lib/upload-guard.server';
import type { loader as rootLoader } from '~/root';
import type { Route } from './+types/route';
import { RequestFile } from './request-file';
import { ShelfColours } from './shelf-colours';

export function meta({ matches }: Route.MetaArgs) {
  const t = metaT(matches);
  return seoMeta({
    origin: siteOrigin(matches),
    path: '/custom',
    title: t('Custom order — Forgea'),
    description: t(
      'Describe what you need or send a 3D file: we quote it and print it at Forgea Lab.',
    ),
  });
}

export async function loader({ url, context, request }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  // A piece of the shop made like someone, from a photo (its page links here).
  const like = likenessOf(url);
  const [materials, colours, showcase, piece] = await Promise.all([
    api.get<{ id: string; code: string; name: string }[]>(
      '/custom-requests/materials',
    ),
    api.get<ShelfColour[]>('/custom-requests/colours'),
    api.shared<ShowcaseView[]>('/showcase/published'),
    like ? api.get<ProductDetail>(`/products/${like.slug}`) : null,
  ]);
  return {
    likeness:
      like && piece?.ok && piece.data.likeness
        ? {
            name: piece.data.name,
            text: likenessText(
              piece.data.name,
              like.colours,
              translatorOf(request),
            ),
          }
        : null,
    materials: materials.ok ? materials.data : [],
    colours: colours.ok ? colours.data : [],
    hasShowcase: showcase.ok && showcase.data.length > 0,
    signInUrl: signInFor(url),
  };
}

export type FileResult =
  | { uploaded: UploadedFile; error?: undefined }
  | { uploaded?: undefined; error: string };
export type EstimateResult =
  | { estimate: RequestEstimate | null; error?: undefined }
  | { estimate?: undefined; error: string };

/** upload (a file) | estimate (instant range) | send (the request). */
export async function action({ request, url, context }: Route.ActionArgs) {
  const api = context.get(apiContext);
  if (!api.hasSession) throw redirect(signInFor(url));
  const form = await readUploadForm(request, api);
  const intent = form.get('intent');

  if (intent === 'upload') {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) {
      return data<FileResult>({ error: 'Choose a file' }, { status: 400 });
    }
    const upload = new FormData();
    upload.set('file', file, file.name);
    const r = await api.postForm<UploadedFile>(
      '/custom-requests/files',
      upload,
    );
    return r.ok
      ? data<FileResult>({ uploaded: r.data })
      : data<FileResult>({ error: r.message }, { status: r.status });
  }

  if (intent === 'estimate') {
    const parsed = validateForm(EstimateRequestDto, {
      fileKey: text(form, 'fileKey'),
      materialId: text(form, 'materialId'),
      quantity: text(form, 'quantity'),
      clientColours: jsonField(form, 'clientColours') ?? undefined,
    });
    if (!parsed.ok) return data<EstimateResult>({ estimate: null });
    const r = await api.post<{ estimate: RequestEstimate | null }>(
      '/custom-requests/estimate',
      parsed.value,
    );
    return r.ok
      ? data<EstimateResult>({ estimate: r.data.estimate })
      : data<EstimateResult>({ error: r.message }, { status: r.status });
  }

  // Made like someone: it can't start without the photo, and a word that they may send it.
  if (form.get('likeness') === '1') {
    if (!/\.(png|jpe?g|webp)$/.test(text(form, 'fileKey') ?? ''))
      return data(
        { errors: {}, message: 'Add a photo of the person first' },
        { status: 400 },
      );
    if (form.get('mayUse') !== 'on')
      return data(
        {
          errors: {},
          message: 'Tick that you may send us this photo',
        },
        { status: 400 },
      );
  }

  const parsed = validateForm(CreateCustomRequestDto, {
    title: text(form, 'title'),
    description: text(form, 'description'),
    quantity: text(form, 'quantity'),
    materialId: text(form, 'materialId'),
    colour: text(form, 'colour'),
    fileKey: text(form, 'fileKey'),
    // The colours of their 3MF they send us themselves.
    clientColours: jsonField(form, 'clientColours') ?? undefined,
  });
  if (!parsed.ok) {
    return data({ errors: parsed.errors, message: undefined }, { status: 400 });
  }
  const r = await api.post<CustomRequestView>('/custom-requests', parsed.value);
  if (r.status === 401) throw redirect(signInFor(url));
  if (!r.ok)
    return data({ errors: {}, message: r.message }, { status: r.status });
  throw redirect(`/requests/${r.data.requestNumber}?sent=1`);
}

export default function CustomOrder({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const t = useT();
  const { materials, colours, signInUrl, hasShowcase, likeness } = loaderData;
  const root = useRouteLoaderData<typeof rootLoader>('root');
  const user = root?.user ?? null;
  const store = root?.store ?? null;
  const [fileKey, setFileKey] = useState<string | null>(null);
  // The colours of their 3MF they send us themselves (none until they tick one).
  const [theirs, setTheirs] = useState<string[]>([]);
  const chooseFile = useCallback((key: string | null) => {
    setFileKey(key);
    setTheirs([]);
  }, []);
  const [materialId, setMaterialId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [colour, setColour] = useState('');
  const sending = useNavigation().state === 'submitting';
  const errors: FieldErrors =
    actionData && 'errors' in actionData && actionData.errors
      ? actionData.errors
      : {};
  const message =
    actionData && 'message' in actionData ? actionData.message : undefined;

  return (
    <main
      className={`${PAGE_WIDTH} grid gap-10 py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`}
    >
      <header className="grid content-start gap-5">
        <h1 className="max-w-[14ch] font-display text-[clamp(2.5rem,5vw,4.5rem)] leading-[0.95] font-extrabold tracking-tight text-balance">
          {likeness
            ? t('A figure of someone you know.')
            : t('Tell us what to make.')}
        </h1>
        {likeness && (
          <ol className="grid max-w-[46ch] list-decimal gap-2 ps-5 text-lg text-text-muted">
            <li>{t('Send a clear photo of their face, from the front.')}</li>
            <li>
              {t('We sculpt them by hand and send you the figure in 3D.')}
            </li>
            <li>{t('You approve it and the price, then we print it.')}</li>
          </ol>
        )}
        <p
          hidden={likeness !== null}
          className="max-w-[46ch] text-lg text-text-muted"
        >
          {t.rich(
            'Describe it, or attach a 3D file or a photo. With an STL file you get a price range at once; we reply with an exact quote{0}. Accept it and we start once the deposit arrives.',
            store
              ? t(', valid for {0} days', store.requests.quoteValidityDays)
              : '',
          )}
        </p>
        {hasShowcase && (
          <p>
            <Link
              to="/showcase"
              className={buttonClass('secondary', 'justify-self-start')}
            >
              {t('See what clients gave us and what we made')}
            </Link>
          </p>
        )}
        {store && (
          <p className="text-sm text-text-muted">
            {t.rich(
              'The deposit is {0}. Questions first?',
              store.requests.depositRefundable
                ? t('refunded if you cancel before printing starts')
                : t('not refundable once paid'),
            )}{' '}
            <WhatsAppLink
              phone={store.whatsappPhone}
              message={t(
                'Hello Forgea! A question before I send a custom request.',
              )}
              className="underline underline-offset-4"
            >
              {t('Ask us on WhatsApp')}
            </WhatsAppLink>
            .
          </p>
        )}
      </header>

      {user ? (
        <section className="grid content-start gap-6 rounded-lg bg-surface p-5 sm:p-8">
          <RequestFile
            photo={likeness !== null}
            fileKey={fileKey}
            onFileKey={chooseFile}
            theirs={theirs}
            onTheirs={setTheirs}
            materialId={materialId}
            quantity={quantity}
            maxMb={store?.requests.customUploadMaxMb ?? null}
            autoQuote={store?.requests.autoQuoteSlicedFiles ?? false}
          />
          <Form method="post" className="grid gap-5" noValidate>
            <input type="hidden" name="intent" value="send" />
            <input type="hidden" name="fileKey" value={fileKey ?? ''} />
            {likeness && <input type="hidden" name="likeness" value="1" />}
            {theirs.length > 0 && (
              <input
                type="hidden"
                name="clientColours"
                value={JSON.stringify(theirs)}
              />
            )}
            <FormAlert message={message} />
            <Field
              label={t('What is it?')}
              name="title"
              required
              placeholder={t('e.g. Wall bracket for a router')}
              defaultValue={
                likeness
                  ? t('{0}, made from a photo', t(likeness.name))
                  : undefined
              }
              error={errors['title']}
            />
            <TextAreaField
              label={t('Describe it')}
              name="description"
              required
              rows={likeness ? 7 : 5}
              defaultValue={likeness?.text}
              error={errors['description']}
              hint={
                likeness
                  ? t(
                      'More photos (from the side, how they dress)? Send them on WhatsApp once the request is in.',
                    )
                  : t(
                      "Size, what it's for, where it goes, anything it must fit.",
                    )
              }
            />
            <div className="grid gap-5 sm:grid-cols-3">
              <Field
                label={t('How many')}
                name="quantity"
                type="number"
                min={1}
                max={REQUEST_QUANTITY_MAX}
                value={quantity}
                onChange={(e) => setQuantity(e.currentTarget.value)}
                error={errors['quantity']}
              />
              <SelectField
                label={t('Material')}
                name="materialId"
                value={materialId}
                onChange={(e) => setMaterialId(e.currentTarget.value)}
                error={errors['materialId']}
              >
                <option value="">{t('You choose')}</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {t(m.name)}
                  </option>
                ))}
              </SelectField>
              <Field
                label={t('Colour (optional)')}
                name="colour"
                value={colour}
                onChange={(e) => setColour(e.currentTarget.value)}
                error={errors['colour']}
              />
            </div>
            <ShelfColours
              colours={colours}
              material={
                materials.find((m) => m.id === materialId)?.code ?? null
              }
              chosen={colour}
              onChoose={setColour}
            />
            {likeness && (
              <CheckboxField
                label={t('It is my photo, or they said I may send it')}
                name="mayUse"
                hint={t('Only our team sees it, and only to make this figure')}
              />
            )}
            <Button
              type="submit"
              disabled={sending}
              className="justify-self-start px-6 py-3 text-base"
            >
              {sending ? <Busy label={t('Sending…')} /> : t('Send request')}
            </Button>
          </Form>
        </section>
      ) : (
        <section className="grid content-start gap-4 rounded-lg bg-surface p-8">
          <h2 className="font-display text-2xl font-bold">
            {t('Sign in to send a request')}
          </h2>
          <p className="text-text-muted">
            {t(
              'We need a way to send you the quote and follow your order. It takes a minute.',
            )}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to={signInUrl}
              className={buttonClass('primary', 'px-6 py-3')}
            >
              {t('Sign in or create an account')}
            </Link>
            <Link to="/contact" className="underline underline-offset-4">
              {t('Just tell us your idea, no account needed')}
            </Link>
          </div>
        </section>
      )}
    </main>
  );
}
