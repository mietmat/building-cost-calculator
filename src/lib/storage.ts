"use client";
import { Project, exampleBuilding } from "./model";

const KEY = "bcc.projects.v1";

export function loadProjects(): Project[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Project[]) : [];
  } catch {
    return [];
  }
}

export function saveProjects(list: Project[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* brak dostępu do localStorage – dane zostają tylko w pamięci */
  }
}

export function newProject(): Project {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), createdAt: now, updatedAt: now, building: exampleBuilding(), priceOverrides: {} };
}

export const pln = (x: number) => new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 0 }).format(x) + " zł";
export const fmt = (x: number, d = 0) => new Intl.NumberFormat("pl-PL", { maximumFractionDigits: d }).format(x);
