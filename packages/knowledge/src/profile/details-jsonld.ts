// The businesses a page describes in its JSON-LD (schema.org). Only own properties are read, at
// most 8 objects deep and 2,000 values, whatever the page sends. Nodes that describe somebody else
// (the author, a review, a brand, a sponsor, a parent or member organisation, the maker of the
// site) are not taken. When several businesses stand on a page, the one whose `url` or `@id` is on
// the page's own site is it; without such a one none of them is surer than 1. Of several on the
// site (branches with a page each) it is the one of the start page, else the one of this page.
import { pageKey, sameSite } from '../frontier.ts';
import { comparable } from '../text.ts';
import type { Sure } from './found.ts';

const MAX_DEPTH = 8;
const MAX_NODES = 2_000;
/** At most this many values of one property are read. */
const MAX_VALUES = 50;

/** `Physician` and `Attorney` are left out: sites describe single persons with them. */
const KINDS = new Set(
  `Organization Corporation LocalBusiness NGO OnlineBusiness OnlineStore AnimalShelter
  AutomotiveBusiness AutoBodyShop AutoDealer AutoPartsStore AutoRental AutoRepair AutoWash GasStation
  MotorcycleDealer MotorcycleRepair ChildCare Dentist DryCleaningOrLaundry EmergencyService
  EmploymentAgency EntertainmentBusiness FinancialService AccountingService InsuranceAgency
  FoodEstablishment Bakery BarOrPub Brewery CafeOrCoffeeShop Distillery FastFoodRestaurant
  IceCreamShop Restaurant Winery GovernmentOffice HealthAndBeautyBusiness BeautySalon DaySpa
  HairSalon HealthClub NailSalon TattooParlor HomeAndConstructionBusiness Electrician
  GeneralContractor HVACBusiness HousePainter Locksmith MovingCompany Plumber RoofingContractor
  InternetCafe LegalService Notary Library LodgingBusiness BedAndBreakfast Campground
  Hostel Hotel Motel Resort MedicalBusiness MedicalClinic MedicalOrganization Optician Pharmacy
  VeterinaryCare ProfessionalService RadioStation RealEstateAgent RecyclingCenter
  SelfStorage ShoppingCenter SportsActivityLocation Store BikeStore BookStore ClothingStore
  ComputerStore ConvenienceStore ElectronicsStore Florist FurnitureStore GardenStore GroceryStore
  HardwareStore HobbyShop HomeGoodsStore JewelryStore LiquorStore MensClothingStore MobilePhoneStore
  OutletStore PetStore ShoeStore SportingGoodsStore TireShop ToyStore TouristInformationCenter
  TravelAgency EducationalOrganization School`.split(/\s+/),
);

/** Keys whose value is about somebody else. */
export const OTHERS = new Set(
  `author review reviews brand sponsor itemReviewed memberOf parentOrganization subOrganization
  creator contributor funder organizer performer manufacturer seller offeredBy employee member
  founder competitor mentions citation comment department location itemListElement worksFor
  affiliation alumniOf containedInPlace containsPlace branchOf broker customer issuedBy
  recognizedBy`.split(/\s+/),
);
/** Keys under which a `provider` is the seller of an offer. */
const OFFERS = new Set(['offers', 'makesOffer', 'hasOfferCatalog']);
/** Keys whose `@id` reference points away from the business itself. */
const AWAY = new Set(['parentOrganization', 'subOrganization', 'memberOf', 'sponsor']);

const READ = [
  'name',
  'legalName',
  'taxID',
  'vatID',
  'identifier',
  'address',
  'telephone',
  'faxNumber',
  'email',
  'sameAs',
] as const;
export type Property = (typeof READ)[number];

export interface Business {
  /** The values of the read properties, arrays opened. */
  readonly values: ReadonlyMap<Property, readonly unknown[]>;
  /** The most that may be said of anything this business says. */
  readonly sure: Sure;
}

export interface Businesses {
  readonly list: readonly Business[];
  /** A node of the page by its `@id`, for references inside one block. */
  readonly byId: ReadonlyMap<string, object>;
}

export const own = (node: object, key: string): unknown =>
  Object.hasOwn(node, key) ? (node as Record<string, unknown>)[key] : undefined;

export function values(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? (value as unknown[]).slice(0, MAX_VALUES) : [value];
}

export const typesOf = (node: object): string[] =>
  values(own(node, '@type'))
    .filter((type): type is string => typeof type === 'string' && type.length <= 100)
    .map((type) => type.replace(/^https?:\/\/schema\.org\//, ''));

/** Whether schema.org calls one of the types a business. */
export const isBusinessType = (types: readonly string[]): boolean =>
  types.some((type) => KINDS.has(type));

interface Entry {
  readonly value: unknown;
  readonly depth: number;
  readonly other: boolean;
  readonly offer: boolean;
}

const absolute = (raw: unknown): string | null =>
  typeof raw === 'string' && raw.length <= 2_000 && /^https?:\/\//i.test(raw) ? raw : null;

export function businessesIn(structured: readonly unknown[], pageUrl: string): Businesses {
  const queue: Entry[] = [];
  let pushed = 0;
  const push = (value: unknown, depth: number, other: boolean, offer: boolean) => {
    if (pushed >= MAX_NODES || depth > MAX_DEPTH) return;
    pushed += 1;
    if (typeof value === 'object' && value !== null) queue.push({ value, depth, other, offer });
  };
  for (let i = 0; i < structured.length && i < MAX_NODES; i += 1) {
    push(structured[i], 0, false, false);
  }

  const found: object[] = [];
  const byId = new Map<string, object>();
  const away = new Set<string>();
  // The same said by a person or an article: a staff member is `memberOf` the business itself.
  const perhapsAway = new Set<string>();
  for (let at = 0; at < queue.length; at += 1) {
    const { value, depth, other, offer } = queue[at] as Entry;
    if (Array.isArray(value)) {
      for (const item of value as unknown[]) {
        if (pushed >= MAX_NODES) break;
        push(item, depth, other, offer);
      }
      continue;
    }
    const node = value as object;
    const types = typesOf(node);
    const isOffer = offer || types.some((type) => type.endsWith('Offer'));
    const id = own(node, '@id');
    const keys = Object.keys(node);
    if (typeof id === 'string' && keys.length > 1 && !byId.has(id)) byId.set(id, node);
    if (!other && isBusinessType(types)) found.push(node);
    for (const key of keys) {
      if (pushed >= MAX_NODES) break;
      if (key === '__proto__') continue;
      const child = own(node, key);
      if (typeof child !== 'object' || child === null) continue;
      if (AWAY.has(key)) {
        for (const item of values(child)) {
          const ref = typeof item === 'object' && item !== null ? own(item, '@id') : item;
          if (typeof ref === 'string') (isBusinessType(types) ? away : perhapsAway).add(ref);
        }
      }
      const elsewhere = other || OTHERS.has(key) || (key === 'provider' && isOffer);
      push(child, depth + 1, elsewhere, isOffer || OFFERS.has(key));
    }
  }

  // The nodes of one business (same `@id`, else same name) are read together.
  interface Group {
    readonly values: Map<Property, unknown[]>;
    own: boolean;
    foreign: boolean;
    /** Its address is the start page of the site; this very page. */
    start: boolean;
    here: boolean;
  }
  const groups = new Map<string, Group>();
  const pageAddress = pageKey(pageUrl);
  let unnamed = 0;
  for (const node of found) {
    const id = own(node, '@id');
    if (typeof id === 'string' && away.has(id)) continue;
    const url = absolute(own(node, 'url'));
    if (typeof id === 'string' && perhapsAway.has(id) && !(url !== null && sameSite(url, pageUrl)))
      continue;
    if (!READ.some((key) => own(node, key) !== undefined)) continue;
    const name = values(own(node, 'name')).find((v): v is string => typeof v === 'string');
    const named = name === undefined ? '' : comparable(name.slice(0, 200));
    let key = typeof id === 'string' ? `id ${id}` : `name ${named}`;
    if (typeof id !== 'string' && named === '') {
      unnamed += 1;
      key = `node ${unnamed}`;
    }
    let group = groups.get(key);
    if (group === undefined) {
      group = { values: new Map(), own: false, foreign: false, start: false, here: false };
      groups.set(key, group);
    }
    const addresses = [url, absolute(id)].filter((a) => a !== null);
    const onSite = addresses.filter((a) => sameSite(a, pageUrl)).map(pageKey);
    if (onSite.some((key) => key !== null && !/[/?]/.test(key))) group.start = true;
    if (onSite.includes(pageAddress)) group.here = true;
    if (onSite.length > 0) group.own = true;
    else if (addresses.length > 0) group.foreign = true;
    for (const property of READ) {
      const list = group.values.get(property) ?? [];
      if (list.length < MAX_VALUES) list.push(...values(own(node, property)));
      group.values.set(property, list);
    }
  }

  const all = [...groups.values()];
  const ours = all.filter((group) => group.own);
  const start = ours.some((group) => group.start);
  const isIt = (group: Group) =>
    group.own && (ours.length === 1 || (start ? group.start : group.here));
  const list = (ours.length > 0 ? ours : all).map((group): Business => {
    const sure = isIt(group) || (all.length === 1 && !group.foreign) ? 3 : 1;
    return { values: group.values, sure };
  });
  return { list, byId };
}
