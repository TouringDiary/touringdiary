import type React from 'react';
import { useState } from 'react';
import { aiGateway } from '@/services/ai/aiGateway';
import { resolvePlatformUserBody } from '@/services/platformControl/resolvePlatformUserMessage';
import type { SponsorPricingSelection } from '../../components/modals/sponsor/SponsorPricingSelector';
import { PLAN_TYPES, type PlanType } from '../../constants/planTypes';
import {
  PLATFORM_FEATURE_FLAG_KEYS,
  PLATFORM_MESSAGE_TEMPLATE_KEYS,
} from '../../constants/platformFeatureFlags';
import { evaluateCachedFeatureFlag } from '../../domain/platformControl/platformFlagCache';
import { getPricingVersions } from '../../services/dataService';
import { uploadPublicMedia } from '../../services/mediaService';
import { submitSponsorRequest } from '../../services/sponsorService';
import { supabase } from '../../services/supabaseClient';
import { registerUser } from '../../services/userService';
import type { User } from '../../types/index';
import {
  SPONSOR_COVER_REQUIRED_MESSAGE,
  sponsorRegistrationFailureMessage,
  sponsorUploadFailureMessage,
  validateSponsorBeforeAccount,
} from './sponsorSubmitGuards';

export interface SponsorFormData {
  companyName: string;
  vatNumber: string;
  contactName: string;
  adminEmail: string;
  adminPhone: string;
  publicName: string;
  address: string;
  cityId: string;
  description: string;
  website: string;
  openingHours: string;
  category: string;
  publicPhone: string;
  languages: string;
  licenseNumber: string;
  sdiCode: string;
  username: string;
  password: string;
  confirmPassword: string;
}

interface UseSponsorFormLogicProps {
  user?: User;
  initialType?: PlanType;
  initialCityId?: string;
  initialPublicName?: string;
  initialAddress?: string;
  initialCategory?: string;
  initialDescription?: string;
  sourcePoiId?: string;
}

export const useSponsorFormLogic = ({
  user,
  initialType = PLAN_TYPES.LOCAL_ACTIVITY,
  initialCityId = '',
  initialPublicName = '',
  initialAddress = '',
  initialCategory = '',
  initialDescription = '',
  sourcePoiId,
}: UseSponsorFormLogicProps) => {
  const isGuest = !user || user.role === 'guest';

  // Form State
  const [step, setStep] = useState<'form' | 'success'>('form');
  const [activeType, setActiveType] = useState<PlanType>(initialType);

  /** Unica selezione listino: id + dati riepilogo (piano, durata, prezzo). */
  const [selectedPricing, setSelectedPricing] = useState<SponsorPricingSelection | null>(null);
  const selectedPlan = selectedPricing?.pricingVersionId ?? null;

  const [formData, setFormData] = useState<SponsorFormData>({
    companyName: user?.companyName || '',
    vatNumber: user?.vatNumber || '',
    contactName: user?.name || '',
    adminEmail: user?.email || '',
    adminPhone: '',
    publicName: initialPublicName || user?.companyName || '',
    address: initialAddress || (user?.city ? `${user.city}, Italia` : ''),
    cityId: initialCityId,
    description: initialDescription,
    category: initialCategory,
    website: '',
    openingHours: '',
    publicPhone: '',
    languages: '',
    licenseNumber: '',
    sdiCode: '',
    username: '',
    password: '',
    confirmPassword: '',
  });

  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  // Status State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleTypeChange = (type: PlanType) => {
    setActiveType(type);
    setSelectedPricing(null); // Resetta la selezione del piano quando il tipo cambia
  };

  const handleMagicRewrite = async () => {
    if (!formData.description?.trim()) return null;

    try {
      const prompt = `Sei un copywriter turistico d'élite. Riscrivi questa descrizione per una vetrina su "Touring Diary". 
            Rendila accattivante, professionale e persuasiva. Max 500 caratteri.
            Testo originale: "${formData.description}"`;

      const response = await aiGateway.generateLegacy({
        model: 'gemini-2.0-pro',
        contents: prompt,
      });

      return response.text?.trim() || null;
    } catch (e) {
      console.error('AI Rewrite Error', e);
      return null;
    }
  };

  const resetForm = () => {
    setStep('form');
    setFormData({
      companyName: user?.companyName || '',
      vatNumber: user?.vatNumber || '',
      contactName: user?.name || '',
      adminEmail: user?.email || '',
      adminPhone: '',
      publicName: user?.companyName || '',
      address: user?.city ? `${user.city}, Italia` : '',
      cityId: '',
      description: '',
      website: '',
      openingHours: '',
      category: '',
      publicPhone: '',
      languages: '',
      licenseNumber: '',
      sdiCode: '',
      username: '',
      password: '',
      confirmPassword: '',
    });
    setCoverImage(null);
    setTermsAccepted(false);
    setPrivacyAccepted(false);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const applicationsFlag = evaluateCachedFeatureFlag(
      PLATFORM_FEATURE_FLAG_KEYS.SPONSOR_APPLICATIONS,
      {
        userRole: user?.role ?? null,
        isAuthenticated: Boolean(user && user.role !== 'guest'),
      },
    );
    if (applicationsFlag && !applicationsFlag.enabled) {
      setErrorMsg(
        resolvePlatformUserBody(
          applicationsFlag.messageKey ?? PLATFORM_MESSAGE_TEMPLATE_KEYS.SPONSOR_APPLICATIONS_PAUSED,
          'Le candidature Sponsor sono temporaneamente sospese.',
        ),
      );
      return;
    }

    if (isGuest) {
      const registrationFlag = evaluateCachedFeatureFlag(
        PLATFORM_FEATURE_FLAG_KEYS.PLATFORM_REGISTRATION,
        {
          userRole: user?.role ?? null,
          isAuthenticated: Boolean(user && user.role !== 'guest'),
        },
      );
      if (registrationFlag && !registrationFlag.enabled) {
        setErrorMsg(
          resolvePlatformUserBody(
            registrationFlag.messageKey ?? PLATFORM_MESSAGE_TEMPLATE_KEYS.REGISTRATION_CLOSED,
            'Le nuove registrazioni sono temporaneamente sospese.',
          ),
        );
        return;
      }
    }

    const localError = validateSponsorBeforeAccount({
      termsAccepted,
      privacyAccepted,
      hasPlan: Boolean(selectedPlan),
      isGuest,
      username: formData.username,
      password: formData.password,
      confirmPassword: formData.confirmPassword,
      coverPresent: coverImage !== null,
    });
    if (localError || !coverImage || !selectedPlan) {
      setErrorMsg(
        localError ??
          (!coverImage
            ? SPONSOR_COVER_REQUIRED_MESSAGE
            : 'Devi selezionare un piano e una durata.'),
      );
      return;
    }

    setIsSubmitting(true);
    try {
      let submitProfileId = user?.id;

      if (isGuest) {
        const registration = await registerUser({
          name: formData.contactName || formData.companyName,
          email: formData.adminEmail,
          password: formData.password,
          username: formData.username.trim(),
        });

        if (registration.error || !registration.user) {
          setErrorMsg(sponsorRegistrationFailureMessage(registration.error));
          return;
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.user) {
          setErrorMsg(
            'Registrazione completata. Conferma la tua email, accedi al tuo account e invia nuovamente la candidatura da questo modulo.',
          );
          return;
        }

        submitProfileId = session.user.id;
      }

      if (!submitProfileId || submitProfileId === 'guest') {
        setErrorMsg('Autenticazione richiesta per inviare la candidatura Sponsor.');
        return;
      }

      const imageUrl = await uploadPublicMedia(coverImage, 'sponsor_covers');
      if (!imageUrl) {
        setErrorMsg(sponsorUploadFailureMessage(isGuest));
        return;
      }

      const versions = await getPricingVersions();
      const selectedVersion = versions.find(
        (version) => version.pricing_version_id === selectedPlan,
      );
      const submittedType =
        selectedVersion && selectedVersion.plan_type in PLAN_TYPES
          ? (selectedVersion.plan_type as PlanType)
          : activeType;

      const success = await submitSponsorRequest(
        {
          companyName: formData.companyName,
          vatNumber: formData.vatNumber,
          contactName: formData.contactName,
          adminEmail: formData.adminEmail,
          adminPhone: formData.adminPhone,
          address: formData.address,
          cityId: formData.cityId,
          description: formData.description,
          publicName: formData.publicName,
          website: formData.website || undefined,
          publicPhone: formData.publicPhone || undefined,
          poiId: sourcePoiId,
          poiSubCategory: formData.category || undefined,
          imageUrl,
          licenseNumber: formData.licenseNumber || undefined,
          languages: formData.languages
            ? formData.languages
                .split(',')
                .map((lang) => lang.trim())
                .filter(Boolean)
            : undefined,
        },
        submittedType,
        selectedPlan,
        submitProfileId,
      );

      if (success) {
        setStep('success');
      } else {
        setErrorMsg("Errore durante l'invio della richiesta.");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Errore sconosciuto.';
      setErrorMsg(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    step,
    activeType,
    selectedPlan,
    selectedPricing,
    formData,
    isSubmitting,
    errorMsg,
    termsAccepted,
    privacyAccepted,
    coverImage,
    isGuest,

    setFormData,
    setTermsAccepted,
    setPrivacyAccepted,
    setCoverImage,
    setErrorMsg,
    setSelectedPricing,

    handleTypeChange,
    handleSubmit,
    resetForm,
    handleMagicRewrite,
  };
};
