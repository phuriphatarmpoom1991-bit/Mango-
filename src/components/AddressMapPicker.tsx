import React, { useCallback, useEffect, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CheckCircle2,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';

interface AddressMapPickerProps {
  lat: number;
  lng: number;
  placeName: string;
  locationConsent: boolean;
  locationConfirmed: boolean;
  gpsSource: 'default' | 'mobile_gps' | 'map_pin' | 'search';
  gpsAccuracyMeters: number | null;
  onConsentChange: (consented: boolean) => void;
  onLocationChange: (coords: {
    lat: number;
    lng: number;
    placeName?: string;
    formattedAddress?: string;
    forceFillAddress?: boolean;
    source?: 'mobile_gps' | 'map_pin' | 'search';
    accuracyMeters?: number | null;
  }) => void;
  onConfirmLocation: () => void;
}

function MapViewportSync({
  lat,
  lng,
  shouldPan,
  onPanned,
}: {
  lat: number;
  lng: number;
  shouldPan: boolean;
  onPanned: () => void;
}) {
  const map = useMap('customer-address-picker');

  useEffect(() => {
    if (map && shouldPan) {
      map.panTo({ lat, lng });
      if ((map.getZoom() ?? 0) < 15) {
        map.setZoom(16);
      }
      onPanned();
    }
  }, [map, lat, lng, shouldPan, onPanned]);

  return null;
}

export function AddressMapPicker({
  lat,
  lng,
  placeName,
  locationConsent,
  locationConfirmed,
  gpsSource,
  gpsAccuracyMeters,
  onConsentChange,
  onLocationChange,
  onConfirmLocation,
}: AddressMapPickerProps) {
  const placesLib = useMapsLibrary('places');
  const [searchQuery, setSearchQuery] = useState('');
  const [shouldPan, setShouldPan] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'info' | 'success' | 'warn';
    text: string;
  } | null>(null);

  const { suggestions, isLoading, resetSession } =
    useAutocompleteSuggestions(searchQuery);

  const resolveAddressFromCoords = useCallback(
    async (
      targetLat: number,
      targetLng: number
    ): Promise<{ formattedAddress: string; placeName: string } | null> => {
      // 1) Primary: server-side Google Maps Geocoding REST API (avoids CORS & legacy JS Geocoder)
      try {
        const resp = await fetch(
          `/api/reverse-geocode?lat=${encodeURIComponent(
            targetLat
          )}&lng=${encodeURIComponent(targetLng)}`
        );
        if (resp.status === 429) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        } else if (resp.ok) {
          const data = (await resp.json()) as {
            formattedAddress?: string;
            plusCode?: string;
          };
          if (data.formattedAddress) {
            return {
              formattedAddress: data.formattedAddress,
              placeName: data.formattedAddress,
            };
          }
        }
      } catch {
        // Fall through to modern Places API (New) fallback
      }

      // 2) Fallback: modern Places API (New) searchNearby via Maps JS SDK
      if (placesLib?.Place?.searchNearby) {
        try {
          const { places } = await placesLib.Place.searchNearby({
            fields: ['displayName', 'formattedAddress'],
            locationRestriction: {
              center: { lat: targetLat, lng: targetLng },
              radius: 150,
            },
            maxResultCount: 1,
          });
          const nearest = places?.[0];
          const addr = nearest?.formattedAddress || nearest?.displayName || '';
          if (addr) {
            return {
              formattedAddress: addr,
              placeName: nearest?.displayName || addr,
            };
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          if (
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('OVER_QUERY_LIMIT') ||
            msg.includes('Quota')
          ) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        }
      }

      return null;
    },
    [placesLib]
  );

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;

      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
        });

        const loc = place.location;
        if (loc) {
          const nextLat = Number(loc.lat().toFixed(6));
          const nextLng = Number(loc.lng().toFixed(6));
          const label =
            place.displayName ||
            place.formattedAddress ||
            suggestion.placePrediction.text.text;

          onLocationChange({
            lat: nextLat,
            lng: nextLng,
            placeName: label.slice(0, 240),
            formattedAddress: place.formattedAddress ?? label,
            forceFillAddress: true,
            source: 'search',
            accuracyMeters: null,
          });
          setShouldPan(true);
          setStatusNotice({
            tone: 'info',
            text: 'ปักหมุดสถานที่และเติมที่อยู่ให้อัตโนมัติแล้ว กรุณากด "ยืนยันการใช้ตำแหน่งนี้"',
          });
        }
        setSearchQuery('');
        resetSession();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('Quota')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setStatusNotice({
          tone: 'warn',
          text: 'ไม่สามารถดึงพิกัดสถานที่นี้ได้ กรุณาคลิกปักหมุดบนแผนที่หรือใช้ GPS มือถือ',
        });
      }
    },
    [placesLib, onLocationChange, resetSession]
  );

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const latLng = ev.detail.latLng;
      if (!latLng) return;
      const nextLat = Number(latLng.lat.toFixed(6));
      const nextLng = Number(latLng.lng.toFixed(6));
      onLocationChange({
        lat: nextLat,
        lng: nextLng,
        placeName: `ปักหมุดบนแผนที่ (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`,
        source: 'map_pin',
        accuracyMeters: null,
      });
      setStatusNotice({
        tone: 'info',
        text: 'อัปเดตตำแหน่งหมุดแล้ว กด "เลือกที่อยู่ในตำแหน่งนี้" เพื่อเติมที่อยู่อัตโนมัติ และกด "ยืนยันการใช้ตำแหน่งนี้"',
      });
    },
    [onLocationChange]
  );

  const handleMarkerDragEnd = useCallback(
    (ev: google.maps.MapMouseEvent) => {
      const latLng = ev.latLng;
      if (!latLng) return;
      const nextLat = Number(latLng.lat().toFixed(6));
      const nextLng = Number(latLng.lng().toFixed(6));
      onLocationChange({
        lat: nextLat,
        lng: nextLng,
        placeName: `ปักหมุดบนแผนที่ (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`,
        source: 'map_pin',
        accuracyMeters: null,
      });
      setStatusNotice({
        tone: 'info',
        text: 'เลื่อนหมุดตำแหน่งแล้ว กด "เลือกที่อยู่ในตำแหน่งนี้" เพื่อดึงที่อยู่ และกด "ยืนยันการใช้ตำแหน่งนี้"',
      });
    },
    [onLocationChange]
  );

  const handleUseCurrentGps = useCallback(() => {
    if (!navigator.geolocation) {
      setStatusNotice({
        tone: 'warn',
        text: 'อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับการดึงพิกัด GPS กรุณาค้นหาหรือปักหมุดบนแผนที่แทน',
      });
      return;
    }

    if (!locationConsent) {
      onConsentChange(true);
    }

    setGpsLoading(true);
    setStatusNotice(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        const accuracy = Number.isFinite(pos.coords.accuracy)
          ? Math.round(pos.coords.accuracy)
          : null;

        onLocationChange({
          lat: nextLat,
          lng: nextLng,
          placeName: `พิกัด GPS มือถือ (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`,
          source: 'mobile_gps',
          accuracyMeters: accuracy,
        });
        setShouldPan(true);

        const resolved = await resolveAddressFromCoords(nextLat, nextLng);
        if (resolved) {
          onLocationChange({
            lat: nextLat,
            lng: nextLng,
            placeName: resolved.placeName.slice(0, 240),
            formattedAddress: resolved.formattedAddress,
            forceFillAddress: true,
            source: 'mobile_gps',
            accuracyMeters: accuracy,
          });
          setStatusNotice({
            tone: 'success',
            text: 'ดึงพิกัด GPS จากมือถือและป้อนที่อยู่อัตโนมัติเรียบร้อยแล้ว กรุณากด "ยืนยันการใช้ตำแหน่งนี้"',
          });
        } else {
          setStatusNotice({
            tone: 'info',
            text: 'ดึงพิกัด GPS จากมือถือสำเร็จแล้ว กรุณาตรวจสอบหรือกรอกรายละเอียดที่อยู่ แล้วกด "ยืนยันการใช้ตำแหน่งนี้"',
          });
        }
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setStatusNotice({
            tone: 'warn',
            text: 'ไม่ได้รับอนุญาตให้เข้าถึงตำแหน่ง GPS จากอุปกรณ์ กรุณาเปิดสิทธิ์ตำแหน่งที่ตั้งในเบราว์เซอร์/มือถือ หรือปักหมุดบนแผนที่แทน',
          });
        } else {
          setStatusNotice({
            tone: 'warn',
            text: 'ไม่สามารถรับสัญญาณ GPS ได้ในขณะนี้ กรุณาลองใหม่อีกครั้งหรือปักหมุดบนแผนที่โดยตรง',
          });
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }, [locationConsent, onConsentChange, onLocationChange, resolveAddressFromCoords]);

  const handleAutoFillAddressHere = useCallback(async () => {
    setResolvingAddress(true);
    setStatusNotice(null);

    const resolved = await resolveAddressFromCoords(lat, lng);
    if (resolved) {
      onLocationChange({
        lat,
        lng,
        placeName: resolved.placeName.slice(0, 240),
        formattedAddress: resolved.formattedAddress,
        forceFillAddress: true,
        source: gpsSource === 'default' ? 'map_pin' : gpsSource,
        accuracyMeters: gpsAccuracyMeters,
      });
      setStatusNotice({
        tone: 'success',
        text: 'ป้อนข้อมูลที่อยู่จากตำแหน่งนี้โดยอัตโนมัติเรียบร้อยแล้ว',
      });
    } else {
      const fallbackAddress = `พิกัด GPS ${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      onLocationChange({
        lat,
        lng,
        placeName: fallbackAddress,
        formattedAddress: fallbackAddress,
        forceFillAddress: true,
        source: gpsSource === 'default' ? 'map_pin' : gpsSource,
        accuracyMeters: gpsAccuracyMeters,
      });
      setStatusNotice({
        tone: 'warn',
        text: 'ไม่สามารถดึงชื่อถนนจากแผนที่ได้ จึงเติมค่าพิกัดลงช่องที่อยู่ให้แทน คุณสามารถพิมพ์รายละเอียดบ้านเลขที่เพิ่มเติมได้',
      });
    }

    setResolvingAddress(false);
  }, [lat, lng, gpsSource, gpsAccuracyMeters, onLocationChange, resolveAddressFromCoords]);

  const handleConfirmClick = () => {
    if (!locationConsent) {
      onConsentChange(true);
    }
    onConfirmLocation();
    setStatusNotice({
      tone: 'success',
      text: 'ยืนยันการใช้ตำแหน่งพิกัดนี้เรียบร้อยแล้ว พิกัดจะถูกส่งไปยังแดชบอร์ดหลังบ้านเมื่อยื่นคำร้อง',
    });
  };

  const sourceLabel =
    gpsSource === 'mobile_gps'
      ? gpsAccuracyMeters !== null
        ? `พิกัดจาก GPS มือถือ (±${gpsAccuracyMeters} ม.)`
        : 'พิกัดจาก GPS มือถือ'
      : gpsSource === 'search'
        ? 'พิกัดจากการค้นหาสถานที่'
        : gpsSource === 'map_pin'
          ? 'พิกัดจากการปักหมุดบนแผนที่'
          : 'ตำแหน่งเริ่มต้น (กรุณาดึง GPS มือถือหรือปักหมุด)';

  return (
    <div className="space-y-4">
      {/* Mobile GPS Consent Box */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={locationConsent}
              onChange={(e) => onConsentChange(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              <strong className="font-semibold text-slate-900">
                ยินยอมให้เข้าถึงตำแหน่ง GPS จากอุปกรณ์มือถือ
              </strong>{' '}
              เพื่อใช้ระบุพิกัดที่อยู่ปัจจุบันและส่งพิกัดตำแหน่งที่ยืนยันแล้วไปยังแดชบอร์ดเจ้าหน้าที่ผู้พิจารณา (สามารถยกเลิกความยินยอมได้ตลอดเวลา)
            </span>
          </label>
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อหมู่บ้าน ถนน ซอย เขต หรือสถานที่ใกล้เคียง..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />

            {(suggestions.length > 0 || isLoading) &&
              searchQuery.trim() !== '' && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-30 max-h-60 overflow-y-auto divide-y divide-slate-100">
                  {isLoading && suggestions.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-slate-500">
                      กำลังค้นหาสถานที่...
                    </div>
                  ) : (
                    suggestions.map((suggestion, idx) => (
                      <button
                        key={suggestion.placePrediction?.placeId ?? idx}
                        type="button"
                        onClick={() => void handleSelectSuggestion(suggestion)}
                        className="w-full text-left px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 flex items-start gap-2.5 transition-colors cursor-pointer"
                      >
                        <MapPin className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">
                          {suggestion.placePrediction?.text.text}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
          </div>

          <button
            type="button"
            onClick={handleUseCurrentGps}
            disabled={gpsLoading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LocateFixed className="w-4 h-4" />
            <span>
              {gpsLoading ? 'กำลังอ่านพิกัดมือถือ...' : 'ดึงพิกัด GPS มือถือ'}
            </span>
          </button>
        </div>
      </div>

      {/* Dedicated Mobile GPS Coordinates Display */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <Navigation className="w-3.5 h-3.5 text-teal-700" />
            <span>ช่องพิกัด GPS ตำแหน่งมือถือ (ส่งเข้าแดชบอร์ดหลังบ้าน)</span>
          </div>
          <span
            className={`font-medium ${
              locationConfirmed ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {locationConfirmed
              ? 'ยืนยันการใช้ตำแหน่งนี้แล้ว'
              : 'รอยืนยันการใช้ตำแหน่งนี้'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              ละติจูด (Latitude GPS)
            </label>
            <input
              type="text"
              readOnly
              value={lat.toFixed(6)}
              aria-label="ค่าละติจูด GPS"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              ลองจิจูด (Longitude GPS)
            </label>
            <input
              type="text"
              readOnly
              value={lng.toFixed(6)}
              aria-label="ค่าลองจิจูด GPS"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>แหล่งที่มา: {sourceLabel}</span>
          <span className="truncate max-w-full sm:max-w-[320px] text-slate-700 font-medium">
            {placeName}
          </span>
        </div>

        {/* Two explicit requested action buttons */}
        <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={resolvingAddress}
            onClick={() => void handleAutoFillAddressHere()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold bg-amber-500 text-white rounded-lg hover:bg-amber-600 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <MapPin className="w-4 h-4 text-white shrink-0" />
            <span>
              {resolvingAddress
                ? 'กำลังดึงที่อยู่อัตโนมัติ...'
                : 'เลือกที่อยู่ในตำแหน่งนี้ (ป้อนที่อยู่อัตโนมัติ)'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleConfirmClick}
            className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
              locationConfirmed
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-emerald-600 text-white hover:bg-emerald-700'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {locationConfirmed
                ? 'ยืนยันตำแหน่งนี้เรียบร้อยแล้ว'
                : 'ยืนยันการใช้ตำแหน่งนี้'}
            </span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <p
          className={`text-xs rounded-lg px-3.5 py-2.5 border ${
            statusNotice.tone === 'success'
              ? 'text-emerald-900 bg-emerald-50 border-emerald-200'
              : statusNotice.tone === 'warn'
                ? 'text-amber-900 bg-amber-50 border-amber-200'
                : 'text-slate-700 bg-slate-50 border-slate-200'
          }`}
        >
          {statusNotice.text}
        </p>
      )}

      {/* Interactive Google Map */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-100">
        <div className="h-[320px] w-full">
          <GoogleMap
            id="customer-address-picker"
            mapId="DEMO_MAP_ID"
            defaultCenter={{ lat, lng }}
            defaultZoom={14}
            gestureHandling="greedy"
            onClick={handleMapClick}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="w-full h-full"
          >
            <MapViewportSync
              lat={lat}
              lng={lng}
              shouldPan={shouldPan}
              onPanned={() => setShouldPan(false)}
            />
            <AdvancedMarker
              position={{ lat, lng }}
              draggable={true}
              onDragEnd={handleMarkerDragEnd}
              title="ลากหมุดหรือคลิกบนแผนที่เพื่อระบุตำแหน่ง"
            >
              <Pin
                background={locationConfirmed ? '#15803D' : '#0F766E'}
                borderColor={locationConfirmed ? '#166534' : '#115E59'}
                glyphColor="#FFFFFF"
                scale={1.15}
              />
            </AdvancedMarker>
          </GoogleMap>
        </div>
      </div>
    </div>
  );
}
