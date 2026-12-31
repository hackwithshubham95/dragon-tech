'use client';

import { useState } from 'react';
import { Crosshair, Loader2, MapPin, Navigation } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

interface CitizenMapPickerProps {
  latitude: number | null;
  longitude: number | null;
  onChange: (lat: number, lng: number, resolvedAddress?: string) => void;
}

const DEFAULT_LAT = 19.1383;
const DEFAULT_LNG = 77.321;

const PRESET_SPOTS = [
  { label: 'Shivaji Chowk', lat: 19.1536, lng: 77.3191 },
  { label: 'Station Road', lat: 19.1604, lng: 77.3137 },
  { label: 'Kranti Chowk', lat: 19.1489, lng: 77.3145 },
  { label: 'CIDCO Sector 4', lat: 19.1721, lng: 77.3348 },
];

export default function CitizenMapPicker({
  latitude,
  longitude,
  onChange,
}: CitizenMapPickerProps) {
  const { lang } = useI18n();
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');

  const lat = latitude ?? DEFAULT_LAT;
  const lng = longitude ?? DEFAULT_LNG;

  const delta = 0.008;
  const bbox = `${(lng - delta).toFixed(5)},${(lat - delta * 0.7).toFixed(5)},${(lng + delta).toFixed(5)},${(lat + delta * 0.7).toFixed(5)}`;
  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${lat.toFixed(5)}%2C${lng.toFixed(5)}`;

  const labels = {
    en: {
      title: 'Pin Location on Map',
      gps: 'Use My GPS',
      locating: 'Locating…',
      hint: 'Tap GPS, choose a landmark pin, or adjust coordinates below.',
      selected: 'Pinned Coordinates',
      notSupported: 'GPS geolocation is not supported in this browser.',
      denied: 'Location permission denied. Pick a landmark or enter coordinates manually.',
    },
    mr: {
      title: 'नकाशावर ठिकाण पिन करा',
      gps: 'माझे GPS वापरा',
      locating: 'शोधत आहे…',
      hint: 'GPS दाबा, खूण निवडा किंवा खालील निर्देशांक बदला.',
      selected: 'पिन केलेले निर्देशांक',
      notSupported: 'या ब्राउझरमध्ये GPS उपलब्ध नाही.',
      denied: 'लोकेशन परवानगी नाकारली. खूण निवडा किंवा हाताने टाका.',
    },
    hi: {
      title: 'मानचित्र पर स्थान पिन करें',
      gps: 'मेरा GPS उपयोग करें',
      locating: 'खोज रहा है…',
      hint: 'GPS दबाएँ, प्रमुख स्थान चुनें या नीचे निर्देशांक बदलें।',
      selected: 'पिन किए गए निर्देशांक',
      notSupported: 'इस ब्राउज़र में GPS समर्थित नहीं है।',
      denied: 'लोकेशन अनुमति अस्वीकृत हुई। प्रमुख स्थान चुनें या मैन्युअल रूप से दर्ज करें।',
    },
  }[lang];

  const handleUseGps = () => {
    setLocError('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocError(labels.notSupported);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        let resolvedAddress: string | undefined;
        try {
          const r = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${nextLat}&lon=${nextLng}`,
            { headers: { Accept: 'application/json' } }
          );
          if (r.ok) {
            const d = await r.json();
            if (d?.display_name) {
              resolvedAddress = String(d.display_name).split(',').slice(0, 3).join(',').trim();
            }
          }
        } catch {
          // Reverse geocode optional
        }
        onChange(nextLat, nextLng, resolvedAddress);
        setLocating(false);
      },
      () => {
        setLocError(labels.denied);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="rounded-xl border border-line bg-white overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-line bg-paper flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-ink inline-flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-brand" /> {labels.title}
        </span>
        <button
          type="button"
          onClick={handleUseGps}
          disabled={locating}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-brand text-white text-[11px] font-bold hover:bg-brand-600 transition disabled:opacity-60 cursor-pointer"
        >
          {locating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Crosshair className="w-3 h-3" />}
          {locating ? labels.locating : labels.gps}
        </button>
      </div>

      <div className="relative h-48 sm:h-56 w-full bg-slate-100">
        <iframe
          title={labels.title}
          src={osmEmbedUrl}
          className="w-full h-full border-0"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
        <div className="pointer-events-none absolute bottom-2 left-2 bg-white/95 backdrop-blur px-2.5 py-1 rounded-lg border border-line text-[10.5px] font-mono text-ink shadow-xs inline-flex items-center gap-1">
          <Navigation className="w-3 h-3 text-brand" />
          {lat.toFixed(5)}, {lng.toFixed(5)}
        </div>
      </div>

      <div className="p-3 space-y-2.5 bg-paper/40">
        <p className="text-[11px] text-muted">{labels.hint}</p>
        <div className="flex flex-wrap gap-1.5">
          {PRESET_SPOTS.map((spot) => {
            const active =
              latitude !== null &&
              longitude !== null &&
              Math.abs(latitude - spot.lat) < 0.0005 &&
              Math.abs(longitude - spot.lng) < 0.0005;
            return (
              <button
                key={spot.label}
                type="button"
                onClick={() => onChange(spot.lat, spot.lng, spot.label)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                  active
                    ? 'bg-brand text-white border-brand'
                    : 'bg-white text-ink border-line hover:border-brand-400'
                }`}
              >
                {spot.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <label className="text-[10.5px] font-bold text-muted">
            Lat
            <input
              type="number"
              step="0.0001"
              min={-90}
              max={90}
              value={lat}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= -90 && v <= 90) onChange(v, lng);
              }}
              className="mt-0.5 w-full rounded-lg border border-line bg-white px-2 py-1 text-[11.5px] font-mono text-ink"
            />
          </label>
          <label className="text-[10.5px] font-bold text-muted">
            Lng
            <input
              type="number"
              step="0.0001"
              min={-180}
              max={180}
              value={lng}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= -180 && v <= 180) onChange(lat, v);
              }}
              className="mt-0.5 w-full rounded-lg border border-line bg-white px-2 py-1 text-[11.5px] font-mono text-ink"
            />
          </label>
        </div>

        {locError && (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
            {locError}
          </p>
        )}
      </div>
    </div>
  );
}
