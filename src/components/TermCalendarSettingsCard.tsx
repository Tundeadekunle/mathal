"use client";

import React, { useState, useEffect } from "react";
import { useAcademic } from "@/lib/academic-context";
import { formatTermDateDisplay, toDateInputValue } from "@/lib/term-dates";
import {
  Calendar,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  AlertCircle,
  Save,
  RefreshCw,
} from "lucide-react";

interface TermCalendarSettingsCardProps {
  compact?: boolean;
}

export default function TermCalendarSettingsCard({
  compact = false,
}: TermCalendarSettingsCardProps) {
  const { session, term } = useAcademic();

  const [vacationDateInput, setVacationDateInput] = useState("");
  const [resumptionDateInput, setResumptionDateInput] = useState("");
  const [timesSchoolOpened, setTimesSchoolOpened] = useState<string>("120");
  const [updatedBy, setUpdatedBy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchSettings() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/term-settings?session=${encodeURIComponent(session)}&term=${encodeURIComponent(term)}`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data.settings) {
            setVacationDateInput(toDateInputValue(data.settings.vacationDate));
            setResumptionDateInput(toDateInputValue(data.settings.resumptionDate));
            setTimesSchoolOpened(String(data.settings.timesSchoolOpened ?? 120));
            setUpdatedBy(data.settings.updatedBy || null);
          }
        }
      } catch {
        // Keep defaults on network failure
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchSettings();
    return () => {
      cancelled = true;
    };
  }, [session, term]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsedDays = Number(timesSchoolOpened);
    if (!Number.isFinite(parsedDays) || !Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 366) {
      setErrorMsg("Number of times school opened must be a whole number between 1 and 366.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/term-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session,
          term,
          vacationDate: vacationDateInput ? formatTermDateDisplay(vacationDateInput) : "",
          resumptionDate: resumptionDateInput ? formatTermDateDisplay(resumptionDateInput) : "",
          timesSchoolOpened: parsedDays,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save term calendar settings.");
      }

      setUpdatedBy(data.settings?.updatedBy || null);
      setSuccessMsg(
        `Saved for ${session} (${term})! All terminal report cards now reflect these dates and school opened days.`
      );
      setTimeout(() => setSuccessMsg(null), 5000);
    } catch (err: any) {
      setErrorMsg(err.message || "Could not save settings to Neon DB.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`bg-white rounded-2xl border border-slate-200/80 shadow-sm ${
        compact ? "p-4" : "p-5"
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center flex-shrink-0">
            <CalendarDays className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold text-slate-900 text-sm">
                Term Calendar &amp; School Opened Settings
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                {session} &bull; {term}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Set the official Vacation Date, Next Term Resumption Date, and total Number of Times School Opened for all terminal report cards in this term.
            </p>
          </div>
        </div>

        {updatedBy && (
          <span className="text-[11px] text-slate-400 font-medium self-start sm:self-center whitespace-nowrap">
            Updated by <strong className="text-slate-600">{updatedBy}</strong>
          </span>
        )}
      </div>

      <form onSubmit={handleSave} className="mt-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {/* Vacation Date */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-700" />
              <span>Vacation Date</span>
            </label>
            <input
              type="date"
              value={vacationDateInput}
              onChange={(e) => setVacationDateInput(e.target.value)}
              disabled={loading || saving}
              className="w-full text-xs py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white font-medium text-slate-800 disabled:opacity-60"
            />
            <span className="text-[10px] text-slate-400 mt-1 block">
              {vacationDateInput
                ? `Displays as: ${formatTermDateDisplay(vacationDateInput)}`
                : "Select closing / vacation date"}
            </span>
          </div>

          {/* Resumption Date */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
              <CalendarClock className="w-3.5 h-3.5 text-amber-600" />
              <span>Next Term Resumption Date</span>
            </label>
            <input
              type="date"
              value={resumptionDateInput}
              onChange={(e) => setResumptionDateInput(e.target.value)}
              disabled={loading || saving}
              className="w-full text-xs py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white font-medium text-slate-800 disabled:opacity-60"
            />
            <span className="text-[10px] text-slate-400 mt-1 block">
              {resumptionDateInput
                ? `Displays as: ${formatTermDateDisplay(resumptionDateInput)}`
                : "Select next term resumption date"}
            </span>
          </div>

          {/* Number of Times School Opened */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-blue-700" />
              <span>Times School Opened (Days)</span>
            </label>
            <input
              type="number"
              min={1}
              max={366}
              step={1}
              required
              value={timesSchoolOpened}
              onChange={(e) => setTimesSchoolOpened(e.target.value)}
              disabled={loading || saving}
              placeholder="e.g. 120"
              className="w-full text-xs py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white font-bold text-slate-900 disabled:opacity-60"
            />
            <span className="text-[10px] text-slate-400 mt-1 block">
              Total school days opened this term (e.g. 60, 120)
            </span>
          </div>
        </div>

        {successMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span className="font-semibold">{successMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span className="font-semibold">{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
          <span className="text-[11px] text-slate-400">
            Changes sync immediately to Neon DB and appear on printed terminal report sheets.
          </span>
          <button
            type="submit"
            disabled={loading || saving}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition-all disabled:opacity-50 cursor-pointer self-end sm:self-auto"
          >
            {saving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Saving Settings...</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5 text-amber-300" />
                <span>Save Term Dates &amp; School Days</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
