import { Branding, BrandingScope, IBrandingDocument } from './branding.model';
import { UpsertBrandingInput } from './branding.validation';

function toDto(doc: IBrandingDocument) {
  return {
    id: String(doc._id),
    scope: doc.scope,
    appName: doc.appName ?? '',
    logoUrl: doc.logoUrl ?? '',
    splash: {
      imageUrl: doc.splash?.imageUrl ?? '',
      backgroundColor: doc.splash?.backgroundColor ?? '',
    },
    loginImages: doc.loginImages ?? [],
    showLogoOnLogin: doc.showLogoOnLogin ?? true,
    banners: (doc.banners ?? []).map((b) => ({
      imageUrl: b.imageUrl,
      title: b.title ?? '',
      linkUrl: b.linkUrl ?? '',
      active: b.active !== false,
      sortOrder: b.sortOrder ?? 0,
    })),
    onboarding: (doc.onboarding ?? []).map((o) => ({
      imageUrl: o.imageUrl,
      title: o.title ?? '',
      body: o.body ?? '',
      sortOrder: o.sortOrder ?? 0,
    })),
    updatedAt: doc.updatedAt?.toISOString?.() ?? null,
    createdAt: doc.createdAt?.toISOString?.() ?? null,
  };
}

const EMPTY_DTO = (scope: BrandingScope) => ({
  id: null as string | null,
  scope,
  appName: '',
  logoUrl: '',
  splash: { imageUrl: '', backgroundColor: '' },
  loginImages: [] as string[],
  showLogoOnLogin: true,
  banners: [] as ReturnType<typeof toDto>['banners'],
  onboarding: [] as ReturnType<typeof toDto>['onboarding'],
  updatedAt: null as string | null,
  createdAt: null as string | null,
});

export class BrandingService {
  async getByScope(scope: BrandingScope) {
    const doc = await Branding.findOne({ scope }).exec();
    if (!doc) return EMPTY_DTO(scope);
    return toDto(doc);
  }

  async upsert(
    scope: BrandingScope,
    userId: string,
    input: UpsertBrandingInput
  ) {
    const banners = (input.banners ?? []).filter((b) => b.imageUrl);
    const onboarding = (input.onboarding ?? []).filter((o) => o.imageUrl);
    const loginImages = (input.loginImages ?? []).filter(Boolean);

    const doc = await Branding.findOneAndUpdate(
      { scope },
      {
        $set: {
          scope,
          appName: input.appName?.trim() ?? '',
          logoUrl: input.logoUrl?.trim() ?? '',
          splash: {
            imageUrl: input.splash?.imageUrl?.trim() ?? '',
            backgroundColor: input.splash?.backgroundColor?.trim() ?? '',
          },
          loginImages,
          showLogoOnLogin: input.showLogoOnLogin ?? true,
          banners,
          onboarding,
          updatedBy: userId,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).exec();

    return toDto(doc!);
  }
}

export const brandingService = new BrandingService();
