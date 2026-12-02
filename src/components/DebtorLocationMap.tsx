import React, { useEffect, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import { ExternalLink, Phone } from 'lucide-react';
import { DebtorRecord } from '../types';
import { formatCurrencyTHB, getPaymentMeta } from '../utils/formatters';

function FitBoundsHelper({ debtors }: { debtors: DebtorRecord[] }) {
  const map = useMap('owner-debtors-map');

  useEffect(() => {
    if (!map || debtors.length === 0) return;

    if (debtors.length === 1) {
      map.setCenter({ lat: debtors[0].lat, lng: debtors[0].lng });
      map.setZoom(15);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    debtors.forEach((d) => {
      if (Number.isFinite(d.lat) && Number.isFinite(d.lng)) {
        bounds.extend({ lat: d.lat, lng: d.lng });
      }
    });
    map.fitBounds(bounds, 56);
  }, [map, debtors]);

  return null;
}

function DebtorPinMarker({
  debtor,
  isSelected,
  onSelect,
  onOpenDetail,
}: {
  debtor: DebtorRecord;
  isSelected: boolean;
  onSelect: () => void;
  onOpenDetail?: (debtor: DebtorRecord) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const paymentMeta = getPaymentMeta(debtor.paymentStatus);
  const principal = debtor.approvedAmount > 0 ? debtor.approvedAmount : debtor.requestedAmount;
  const remaining = Math.max(0, principal - debtor.totalPaid);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: debtor.lat, lng: debtor.lng }}
        onClick={onSelect}
        title={debtor.fullName}
      >
        <Pin
          background={paymentMeta.pinColor}
          borderColor="#0F172A"
          glyphColor="#FFFFFF"
          scale={isSelected ? 1.25 : 1.0}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={280}
          onCloseClick={onSelect}
        >
          <div className="p-1 text-slate-900 space-y-1.5">
            <div className="font-semibold text-sm">{debtor.fullName}</div>
            <div className="text-xs text-slate-600 flex items-center gap-1.5">
              <Phone className="w-3 h-3" />
              <span className="tabular-nums">{debtor.phone}</span>
            </div>
            <div className="text-xs text-slate-600 line-clamp-2">
              {debtor.addressText}
            </div>
            <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
              <span className={`font-medium ${paymentMeta.textClass}`}>
                {paymentMeta.label}
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                คงเหลือ {formatCurrencyTHB(remaining)}
              </span>
            </div>
            {onOpenDetail && (
              <button
                type="button"
                onClick={() => onOpenDetail(debtor)}
                className="w-full mt-1.5 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
              >
                ดูข้อมูลลูกหนี้
              </button>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function DebtorLocationMap({
  debtors,
  heightClass = 'h-[480px]',
  onOpenDetail,
  singleDebtorMode = false,
}: {
  debtors: DebtorRecord[];
  heightClass?: string;
  onOpenDetail?: (debtor: DebtorRecord) => void;
  singleDebtorMode?: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const defaultCenter =
    debtors.length > 0
      ? { lat: debtors[0].lat, lng: debtors[0].lng }
      : { lat: 13.756331, lng: 100.501765 };

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-100">
      <div className={`${heightClass} w-full`}>
        <GoogleMap
          id={singleDebtorMode ? undefined : 'owner-debtors-map'}
          mapId="DEMO_MAP_ID"
          defaultCenter={defaultCenter}
          defaultZoom={singleDebtorMode ? 15 : 11}
          gestureHandling="greedy"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          className="w-full h-full"
        >
          {!singleDebtorMode && <FitBoundsHelper debtors={debtors} />}
          {debtors.map((d) => (
            <DebtorPinMarker
              key={d.id}
              debtor={d}
              isSelected={selectedId === d.id}
              onSelect={() => setSelectedId((prev) => (prev === d.id ? null : d.id))}
              onOpenDetail={onOpenDetail}
            />
          ))}
        </GoogleMap>
      </div>

      {singleDebtorMode && debtors[0] && (
        <div className="px-4 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-600">
          <span className="font-mono tabular-nums">
            พิกัด: {debtors[0].lat.toFixed(6)}, {debtors[0].lng.toFixed(6)}
          </span>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${debtors[0].lat},${debtors[0].lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-medium text-teal-700 hover:text-teal-900"
          >
            <span>เปิดใน Google Maps</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}
    </div>
  );
}
