import { ValidationError } from './errors';
import { requireText } from './validation';

export interface DeliveryLocation {
  postalCode: string | null;
  locality: string | null;
  neighborhood: string | null;
}

interface GeocodingAddress {
  postcode?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  neighbourhood?: string;
  quarter?: string;
  suburb?: string;
}

export function locationFromGeocoding(address?: GeocodingAddress): DeliveryLocation {
  const firstText = (...values: unknown[]) =>
    values.find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.trim() ?? null;

  return {
    postalCode: firstText(address?.postcode),
    locality: firstText(address?.city, address?.town, address?.village, address?.municipality),
    neighborhood: firstText(address?.neighbourhood, address?.quarter, address?.suburb),
  };
}

export function validateDeliveryLocation(location?: DeliveryLocation | null): DeliveryLocation {
  if (location != null && (typeof location !== 'object' || Array.isArray(location))) {
    throw new ValidationError('Los datos de ubicacion no son validos');
  }
  const field = (value: unknown, label: string, maxLength: number) => {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value !== 'string') throw new ValidationError(`El campo "${label}" no es valido`);
    if (!value.trim()) return null;
    return requireText(value, label, maxLength);
  };

  return {
    postalCode: field(location?.postalCode, 'codigo postal', 30),
    locality: field(location?.locality, 'localidad', 150),
    neighborhood: field(location?.neighborhood, 'barrio', 150),
  };
}
