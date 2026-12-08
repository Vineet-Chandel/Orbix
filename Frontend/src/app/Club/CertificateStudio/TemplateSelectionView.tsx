import React, { useState, useEffect, useId, useMemo, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
    UploadCloud,
    Copy,
    Trash2,
    Edit3,
    Sparkles,
    AlertTriangle,
    ArrowRight,
    Eye,
    X,
    CheckCircle2,
    RefreshCw,
    Info,
    Sliders,
    Award,
    Lock,
    Check,
    LayoutGrid,
    CalendarDays,
    Trophy,
    Users,
    GraduationCap,
    type LucideIcon,
} from "lucide-react";
import { useToast } from "../../../context/ToastContext";
import { NeoColorPicker } from "../../../components/NeoColorPicker";
import { CertificateThumbnailPreview } from "./CertificateThumbnailPreview";
import {
    recordCertificateTemplateView,
    type CertificateTemplateActivity,
    type CertificateTemplateRankings,
    duplicateCertificateTemplate,
    archiveCertificateTemplate,
    renameCertificateTemplate,
    uploadCertificateBackground,
} from "../../../api/certificateStudioApi";
import {
    clubCertificatesApi,
    useGetSystemCertificateTemplatesQuery,
    useGetClubCertificateTemplatesQuery,
    useGetCertificateTemplateActivityQuery,
    useGetCertificateTemplateRankingsQuery,
} from "../../../store/clubCertificatesApi";
import { useAppDispatch } from "../../../store";
import type { CertificateDesign, CertificateTemplateRecord } from "../../../types/certificateStudio";
import { CertificateCarousel, CertificateTemplateGallery, ContinueDesigning } from "./CertificateTemplateGallery";
import { recommendTemplates, templatesById, uniqueTemplates } from "./templateDiscovery";
import { ConfirmationModal } from "../../../components/ConfirmationModal";
import { NeoSelect } from "../../../components/NeoSelect";
import { NeoCheckbox } from "../../../components/NeoCheckbox";

// ============================================================================
// AUTHENTIC MINIATURE CERTIFICATE THUMBNAIL RENDERER
// Draws real certificate background, borders, title, dynamic tokens, signature, QR
// ============================================================================
export { CertificateThumbnailPreview } from "./CertificateThumbnailPreview";

// ============================================================================
// PREDEFINED PAPER SIZES & SCRATCH DESIGN PRESETS (PHASE 4)
// ============================================================================
export interface PaperSizeSpec {
    id: string;
    name: string;
    label: string;
    width: number;
    height: number;
    orientation: "landscape" | "portrait";
    aspectRatio: string;
    description: string;
}

export const PREDEFINED_PAPER_SIZES: PaperSizeSpec[] = [
    {
        id: "a4-landscape",
        name: "A4 Landscape",
        label: "A4 Horizontal (842 × 595 pt)",
        width: 842,
        height: 595,
        orientation: "landscape",
        aspectRatio: "1.415 : 1",
        description: "Standard international format for completion, workshop, and hackathon certificates",
    },
    {
        id: "a4-portrait",
        name: "A4 Portrait",
        label: "A4 Vertical (595 × 842 pt)",
        width: 595,
        height: 842,
        orientation: "portrait",
        aspectRatio: "1 : 1.415",
        description: "Vertical diploma format ideal for academic honors, fellowships, and formal degrees",
    },
    {
        id: "letter-landscape",
        name: "US Letter Landscape",
        label: "US Letter Horizontal (792 × 612 pt)",
        width: 792,
        height: 612,
        orientation: "landscape",
        aspectRatio: "1.294 : 1",
        description: "North American format for corporate credentials, summits, and symposiums",
    },
    {
        id: "letter-portrait",
        name: "US Letter Portrait",
        label: "US Letter Vertical (612 × 792 pt)",
        width: 612,
        height: 792,
        orientation: "portrait",
        aspectRatio: "1 : 1.294",
        description: "Vertical institutional diploma format conforming to ANSI standard Letter paper",
    },
    {
        id: "square-credential",
        name: "Square Credential",
        label: "Square 1:1 (600 × 600 pt)",
        width: 600,
        height: 600,
        orientation: "landscape",
        aspectRatio: "1 : 1",
        description: "Square format optimized for LinkedIn shares, portfolio badges, and social media showcase",
    },
];

export interface ScratchPresetSpec {
    id: string;
    title: string;
    badge: string;
    description: string;
    design: CertificateDesign;
}

export const SCRATCH_DESIGN_PRESETS: ScratchPresetSpec[] = [
    {
        id: "minimalist-modern",
        title: "Minimalist Modern",
        badge: "Clean Contemporary",
        description: "Crisp white canvas with modern slate borders, cobalt accent bar, and geometric sans typography.",
        design: {
            page: { width: 842, height: 595, orientation: "landscape", unit: "pt" },
            background: {
                type: "color",
                color: "#FFFFFF",
                borderStyle: "modern",
                borderWidth: 6,
                borderColor: "#0F172A",
                accentColor: "#2563EB",
            },
            elements: [
                {
                    id: "sc_min_title",
                    type: "static-text",
                    x: 60,
                    y: 70,
                    width: 722,
                    height: 44,
                    zIndex: 1,
                    text: "CERTIFICATE OF ACHIEVEMENT",
                    style: { fontFamily: "Inter", fontSize: 26, fontWeight: "900", color: "#0F172A", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_min_sub",
                    type: "static-text",
                    x: 60,
                    y: 130,
                    width: 722,
                    height: 22,
                    zIndex: 2,
                    text: "THIS HONOR IS PROUDLY PRESENTED TO",
                    style: { fontFamily: "Inter", fontSize: 11, fontWeight: "bold", color: "#64748B", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_min_name",
                    type: "dynamic-text",
                    x: 60,
                    y: 180,
                    width: 722,
                    height: 56,
                    zIndex: 3,
                    fieldKey: "recipient.name",
                    fallbackValue: "Aarav Sharma",
                    style: { fontFamily: "Playfair Display", fontSize: 36, fontWeight: "bold", color: "#0F172A", textAlign: "center" },
                },
                {
                    id: "sc_min_desc",
                    type: "dynamic-text",
                    x: 100,
                    y: 260,
                    width: 642,
                    height: 48,
                    zIndex: 4,
                    fieldKey: "award.description",
                    fallbackValue: "For demonstrating exemplary commitment, architectural excellence, and technical mastery.",
                    style: { fontFamily: "Inter", fontSize: 13, fontWeight: "normal", color: "#334155", textAlign: "center", lineHeight: 1.5 },
                },
                {
                    id: "sc_min_event",
                    type: "dynamic-text",
                    x: 100,
                    y: 330,
                    width: 642,
                    height: 32,
                    zIndex: 5,
                    fieldKey: "event.title",
                    fallbackValue: "National Cloud Native Summit 2026",
                    style: { fontFamily: "Inter", fontSize: 15, fontWeight: "bold", color: "#1E293B", textAlign: "center" },
                },
                {
                    id: "sc_min_qr",
                    type: "qr-code",
                    x: 60,
                    y: 470,
                    width: 60,
                    height: 60,
                    zIndex: 6,
                    fieldKey: "certificate.credentialCode",
                },
                {
                    id: "sc_min_sig",
                    type: "signature",
                    x: 610,
                    y: 475,
                    width: 170,
                    height: 50,
                    zIndex: 7,
                    signerName: "Prof. Rajesh Verma",
                    signerTitle: "Faculty Coordinator & Club Advisor",
                    style: { borderColor: "#0F172A", color: "#0F172A" },
                },
            ],
        },
    },
    {
        id: "academic-honors",
        title: "Academic Honors Diploma",
        badge: "Formal Parchment",
        description: "Classic parchment tone with gold ornate corner motifs, serif headings, and academic seal.",
        design: {
            page: { width: 595, height: 842, orientation: "portrait", unit: "pt" },
            background: {
                type: "color",
                color: "#FAF6EE",
                borderStyle: "ornate",
                borderWidth: 4,
                borderColor: "#B45309",
                accentColor: "#D97706",
            },
            elements: [
                {
                    id: "sc_acad_inst",
                    type: "dynamic-text",
                    x: 40,
                    y: 80,
                    width: 515,
                    height: 30,
                    zIndex: 1,
                    fieldKey: "recipient.collegeName",
                    fallbackValue: "DELHI TECHNOLOGICAL UNIVERSITY",
                    style: { fontFamily: "Inter", fontSize: 13, fontWeight: "bold", color: "#78350F", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_acad_title",
                    type: "static-text",
                    x: 40,
                    y: 130,
                    width: 515,
                    height: 50,
                    zIndex: 2,
                    text: "DIPLOMA OF EXCELLENCE",
                    style: { fontFamily: "Playfair Display", fontSize: 26, fontWeight: "900", color: "#451A03", textAlign: "center" },
                },
                {
                    id: "sc_acad_sub",
                    type: "static-text",
                    x: 40,
                    y: 200,
                    width: 515,
                    height: 24,
                    zIndex: 3,
                    text: "BE IT KNOWN TO ALL PERSONS THAT",
                    style: { fontFamily: "Inter", fontSize: 10, fontWeight: "bold", color: "#92400E", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_acad_name",
                    type: "dynamic-text",
                    x: 40,
                    y: 245,
                    width: 515,
                    height: 60,
                    zIndex: 4,
                    fieldKey: "recipient.name",
                    fallbackValue: "Aarav Sharma",
                    style: { fontFamily: "Playfair Display", fontSize: 34, fontWeight: "bold", color: "#1E293B", textAlign: "center" },
                },
                {
                    id: "sc_acad_dept",
                    type: "dynamic-text",
                    x: 40,
                    y: 330,
                    width: 515,
                    height: 28,
                    zIndex: 5,
                    fieldKey: "recipient.department",
                    fallbackValue: "Department of Computer Science & Engineering",
                    style: { fontFamily: "Inter", fontSize: 12, fontWeight: "600", color: "#78350F", textAlign: "center" },
                },
                {
                    id: "sc_acad_desc",
                    type: "dynamic-text",
                    x: 50,
                    y: 390,
                    width: 495,
                    height: 60,
                    zIndex: 6,
                    fieldKey: "award.description",
                    fallbackValue: "Having demonstrated outstanding academic merit, algorithmic rigor, and continuous contributions to university projects.",
                    style: { fontFamily: "Playfair Display", fontSize: 13, fontWeight: "normal", color: "#451A03", textAlign: "center", lineHeight: 1.5 },
                },
                {
                    id: "sc_acad_badge",
                    type: "badge",
                    x: 267,
                    y: 490,
                    width: 60,
                    height: 60,
                    zIndex: 7,
                    text: "SEAL",
                    style: { backgroundColor: "#D97706", color: "#FFFFFF", fontSize: 11, fontWeight: "900", borderRadius: 30 },
                },
                {
                    id: "sc_acad_sig1",
                    type: "signature",
                    x: 50,
                    y: 720,
                    width: 170,
                    height: 50,
                    zIndex: 8,
                    signerName: "Dr. Alok Mittal",
                    signerTitle: "Dean of Academic Affairs",
                    style: { borderColor: "#78350F", color: "#78350F" },
                },
                {
                    id: "sc_acad_sig2",
                    type: "signature",
                    x: 375,
                    y: 720,
                    width: 170,
                    height: 50,
                    zIndex: 9,
                    signerName: "Prof. Rajesh Verma",
                    signerTitle: "Faculty Coordinator",
                    style: { borderColor: "#78350F", color: "#78350F" },
                },
            ],
        },
    },
    {
        id: "grand-champion",
        title: "Grand Champion Gold",
        badge: "Winner & Honors",
        description: "Double gold frame with victory badge, bold position title, and celebratory contrast styling.",
        design: {
            page: { width: 842, height: 595, orientation: "landscape", unit: "pt" },
            background: {
                type: "color",
                color: "#FFFDF5",
                borderStyle: "double",
                borderWidth: 6,
                borderColor: "#D97706",
                accentColor: "#F59E0B",
            },
            elements: [
                {
                    id: "sc_champ_badge",
                    type: "badge",
                    x: 396,
                    y: 45,
                    width: 50,
                    height: 50,
                    zIndex: 1,
                    text: "1ST",
                    style: { backgroundColor: "#F59E0B", color: "#000000", fontSize: 13, fontWeight: "900", borderRadius: 25 },
                },
                {
                    id: "sc_champ_title",
                    type: "static-text",
                    x: 60,
                    y: 110,
                    width: 722,
                    height: 45,
                    zIndex: 2,
                    text: "GRAND CHAMPIONSHIP AWARD",
                    style: { fontFamily: "Space Grotesk", fontSize: 28, fontWeight: "900", color: "#92400E", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_champ_pos",
                    type: "dynamic-text",
                    x: 60,
                    y: 165,
                    width: 722,
                    height: 28,
                    zIndex: 3,
                    fieldKey: "award.position",
                    fallbackValue: "WINNER — FIRST PLACE",
                    style: { fontFamily: "Space Grotesk", fontSize: 15, fontWeight: "900", color: "#B45309", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_champ_name",
                    type: "dynamic-text",
                    x: 60,
                    y: 220,
                    width: 722,
                    height: 56,
                    zIndex: 4,
                    fieldKey: "recipient.name",
                    fallbackValue: "Aarav Sharma",
                    style: { fontFamily: "Playfair Display", fontSize: 38, fontWeight: "bold", color: "#000000", textAlign: "center" },
                },
                {
                    id: "sc_champ_event",
                    type: "dynamic-text",
                    x: 60,
                    y: 300,
                    width: 722,
                    height: 32,
                    zIndex: 5,
                    fieldKey: "event.title",
                    fallbackValue: "Orbix National HackSphere 2026",
                    style: { fontFamily: "Space Grotesk", fontSize: 16, fontWeight: "bold", color: "#1E293B", textAlign: "center" },
                },
                {
                    id: "sc_champ_qr",
                    type: "qr-code",
                    x: 60,
                    y: 470,
                    width: 60,
                    height: 60,
                    zIndex: 6,
                    fieldKey: "certificate.credentialCode",
                },
                {
                    id: "sc_champ_sig",
                    type: "signature",
                    x: 610,
                    y: 475,
                    width: 170,
                    height: 50,
                    zIndex: 7,
                    signerName: "Prof. Rajesh Verma",
                    signerTitle: "Chief Evaluation Jury",
                    style: { borderColor: "#D97706", color: "#92400E" },
                },
            ],
        },
    },
    {
        id: "neo-brutalist",
        title: "Neo-Brutalist High-Contrast",
        badge: "Orbix Signature",
        description: "Heavy 8pt solid black border, Canary Yellow header bar, and punchy Space Grotesk typography.",
        design: {
            page: { width: 842, height: 595, orientation: "landscape", unit: "pt" },
            background: {
                type: "color",
                color: "#FFFFFF",
                borderStyle: "neo-brutalist",
                borderWidth: 8,
                borderColor: "#000000",
                accentColor: "#FFE566",
            },
            elements: [
                {
                    id: "sc_nb_title",
                    type: "static-text",
                    x: 50,
                    y: 65,
                    width: 742,
                    height: 48,
                    zIndex: 1,
                    text: "ORBIX MERIT CREDENTIAL",
                    style: { fontFamily: "Space Grotesk", fontSize: 30, fontWeight: "900", color: "#000000", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_nb_sub",
                    type: "static-text",
                    x: 50,
                    y: 125,
                    width: 742,
                    height: 24,
                    zIndex: 2,
                    text: "OFFICIAL VERIFIED CAMPUS RECORD",
                    style: { fontFamily: "Space Grotesk", fontSize: 12, fontWeight: "bold", color: "#000000", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_nb_name",
                    type: "dynamic-text",
                    x: 50,
                    y: 180,
                    width: 742,
                    height: 60,
                    zIndex: 3,
                    fieldKey: "recipient.name",
                    fallbackValue: "Aarav Sharma",
                    style: { fontFamily: "Space Grotesk", fontSize: 36, fontWeight: "900", color: "#000000", textAlign: "center" },
                },
                {
                    id: "sc_nb_event",
                    type: "dynamic-text",
                    x: 80,
                    y: 270,
                    width: 682,
                    height: 34,
                    zIndex: 4,
                    fieldKey: "event.title",
                    fallbackValue: "Orbix Developer Championship 2026",
                    style: { fontFamily: "Space Grotesk", fontSize: 16, fontWeight: "bold", color: "#000000", textAlign: "center" },
                },
                {
                    id: "sc_nb_code",
                    type: "dynamic-text",
                    x: 80,
                    y: 330,
                    width: 682,
                    height: 26,
                    zIndex: 5,
                    fieldKey: "certificate.credentialCode",
                    fallbackValue: "ORB-SOC-2026-F9A3B2",
                    style: { fontFamily: "Courier Prime", fontSize: 13, fontWeight: "bold", color: "#000000", textAlign: "center" },
                },
                {
                    id: "sc_nb_qr",
                    type: "qr-code",
                    x: 60,
                    y: 460,
                    width: 65,
                    height: 65,
                    zIndex: 6,
                    fieldKey: "certificate.credentialCode",
                },
                {
                    id: "sc_nb_sig",
                    type: "signature",
                    x: 600,
                    y: 470,
                    width: 180,
                    height: 52,
                    zIndex: 7,
                    signerName: "Prof. Rajesh Verma",
                    signerTitle: "Faculty Coordinator & Club Advisor",
                    style: { borderColor: "#000000", color: "#000000" },
                },
            ],
        },
    },
    {
        id: "executive-corporate",
        title: "Executive Corporate Slate",
        badge: "Industry Standard",
        description: "Sophisticated slate background, deep navy double frame, and crisp corporate styling.",
        design: {
            page: { width: 842, height: 595, orientation: "landscape", unit: "pt" },
            background: {
                type: "color",
                color: "#F8FAFC",
                borderStyle: "double",
                borderWidth: 5,
                borderColor: "#1E293B",
                accentColor: "#475569",
            },
            elements: [
                {
                    id: "sc_corp_title",
                    type: "static-text",
                    x: 60,
                    y: 75,
                    width: 722,
                    height: 44,
                    zIndex: 1,
                    text: "CERTIFICATE OF PROFESSIONAL MERIT",
                    style: { fontFamily: "Inter", fontSize: 25, fontWeight: "bold", color: "#0F172A", textAlign: "center", letterSpacing: 1.5 },
                },
                {
                    id: "sc_corp_sub",
                    type: "static-text",
                    x: 60,
                    y: 135,
                    width: 722,
                    height: 22,
                    zIndex: 2,
                    text: "FOR DEMONSTRATED TECHNICAL COMPETENCE AND CONTRIBUTION",
                    style: { fontFamily: "Inter", fontSize: 10, fontWeight: "bold", color: "#64748B", textAlign: "center", letterSpacing: 2 },
                },
                {
                    id: "sc_corp_name",
                    type: "dynamic-text",
                    x: 60,
                    y: 190,
                    width: 722,
                    height: 56,
                    zIndex: 3,
                    fieldKey: "recipient.name",
                    fallbackValue: "Aarav Sharma",
                    style: { fontFamily: "Inter", fontSize: 34, fontWeight: "900", color: "#0F172A", textAlign: "center" },
                },
                {
                    id: "sc_corp_desc",
                    type: "dynamic-text",
                    x: 90,
                    y: 270,
                    width: 662,
                    height: 44,
                    zIndex: 4,
                    fieldKey: "award.description",
                    fallbackValue: "Successfully completing comprehensive enterprise workshop training and technical assessments.",
                    style: { fontFamily: "Inter", fontSize: 13, fontWeight: "normal", color: "#334155", textAlign: "center", lineHeight: 1.5 },
                },
                {
                    id: "sc_corp_event",
                    type: "dynamic-text",
                    x: 90,
                    y: 335,
                    width: 662,
                    height: 30,
                    zIndex: 5,
                    fieldKey: "event.title",
                    fallbackValue: "Enterprise Software Architecture Summit 2026",
                    style: { fontFamily: "Inter", fontSize: 14, fontWeight: "bold", color: "#1E293B", textAlign: "center" },
                },
                {
                    id: "sc_corp_qr",
                    type: "qr-code",
                    x: 60,
                    y: 470,
                    width: 60,
                    height: 60,
                    zIndex: 6,
                    fieldKey: "certificate.credentialCode",
                },
                {
                    id: "sc_corp_sig",
                    type: "signature",
                    x: 610,
                    y: 475,
                    width: 170,
                    height: 50,
                    zIndex: 7,
                    signerName: "Prof. Rajesh Verma",
                    signerTitle: "Program Director",
                    style: { borderColor: "#1E293B", color: "#0F172A" },
                },
            ],
        },
    },
];

export function createBlankPaperDesign(spec: PaperSizeSpec): CertificateDesign {
    const width = spec.width;
    const height = spec.height;
    const isPortrait = spec.orientation === "portrait";

    return {
        page: { width, height, orientation: spec.orientation, unit: "pt" },
        background: {
            type: "color",
            color: "#FFFFFF",
            borderStyle: "double",
            borderWidth: 5,
            borderColor: "#0F172A",
            accentColor: "#2563EB",
        },
        elements: [
            {
                id: `bk_title_${Date.now()}`,
                type: "static-text",
                x: Math.round(width * 0.1),
                y: Math.round(height * (isPortrait ? 0.12 : 0.14)),
                width: Math.round(width * 0.8),
                height: 44,
                zIndex: 1,
                text: "CERTIFICATE OF APPRECIATION",
                style: {
                    fontFamily: "Space Grotesk",
                    fontSize: Math.min(30, Math.round(width / 26)),
                    fontWeight: "900",
                    color: "#0F172A",
                    textAlign: "center",
                    letterSpacing: 2,
                },
            },
            {
                id: `bk_sub_${Date.now()}`,
                type: "static-text",
                x: Math.round(width * 0.1),
                y: Math.round(height * (isPortrait ? 0.22 : 0.25)),
                width: Math.round(width * 0.8),
                height: 24,
                zIndex: 2,
                text: "THIS HONOR IS PROUDLY PRESENTED TO",
                style: {
                    fontFamily: "Inter",
                    fontSize: Math.min(12, Math.round(width / 60)),
                    fontWeight: "bold",
                    color: "#64748B",
                    textAlign: "center",
                    letterSpacing: 2,
                },
            },
            {
                id: `bk_name_${Date.now()}`,
                type: "dynamic-text",
                x: Math.round(width * 0.1),
                y: Math.round(height * (isPortrait ? 0.34 : 0.38)),
                width: Math.round(width * 0.8),
                height: 56,
                zIndex: 3,
                fieldKey: "recipient.name",
                fallbackValue: "Recipient Full Name",
                style: {
                    fontFamily: "Playfair Display",
                    fontSize: Math.min(36, Math.round(width / 22)),
                    fontWeight: "bold",
                    color: "#0F172A",
                    textAlign: "center",
                },
            },
            {
                id: `bk_event_${Date.now()}`,
                type: "dynamic-text",
                x: Math.round(width * 0.12),
                y: Math.round(height * (isPortrait ? 0.48 : 0.54)),
                width: Math.round(width * 0.76),
                height: 36,
                zIndex: 4,
                fieldKey: "event.title",
                fallbackValue: "Annual Technical Symposium & HackSphere 2026",
                style: {
                    fontFamily: "Inter",
                    fontSize: Math.min(16, Math.round(width / 48)),
                    fontWeight: "bold",
                    color: "#1E293B",
                    textAlign: "center",
                },
            },
            {
                id: `bk_qr_${Date.now()}`,
                type: "qr-code",
                x: Math.round(width * 0.08),
                y: Math.round(height - 100),
                width: 55,
                height: 55,
                zIndex: 5,
                fieldKey: "certificate.credentialCode",
            },
            {
                id: `bk_sig_${Date.now()}`,
                type: "signature",
                x: Math.round(width - (isPortrait ? 200 : 220)),
                y: Math.round(height - 95),
                width: isPortrait ? 150 : 170,
                height: 48,
                zIndex: 6,
                signerName: "Prof. Rajesh Verma",
                signerTitle: "Faculty Coordinator & Club Advisor",
                style: {
                    borderColor: "#0F172A",
                    color: "#0F172A",
                },
            },
        ],
    };
}

// ============================================================================
// MAIN TEMPLATE SELECTION VIEW
// ============================================================================
interface TemplateSelectionViewProps {
    onSelectTemplate: (design: CertificateDesign, templateName: string, templateId?: string) => void;
    clubId: string;
    onBackToLibrary: () => void;
    initialTab?: "library" | "upload";
    scrollTarget?: {
        id: "certificate-template-overview" | "reusable-design-presets";
        nonce: number;
    } | null;
    onScrollTargetHandled?: () => void;
    onIssueWithTemplate?: (design: CertificateDesign, templateName: string, templateId?: string) => void;
}

export const TemplateSelectionView: React.FC<TemplateSelectionViewProps> = ({
    onSelectTemplate,
    clubId,
    onBackToLibrary,
    initialTab = "library",
    scrollTarget = null,
    onScrollTargetHandled,
    onIssueWithTemplate,
}) => {
    const toast = useToast();
    const dispatch = useAppDispatch();
    const prefersReducedMotion = useReducedMotion();

    const startTab = initialTab;

    const systemTemplatesQuery = useGetSystemCertificateTemplatesQuery(clubId, {
        skip: startTab !== "library",
        refetchOnMountOrArgChange: 300,
    });
    const clubTemplatesQuery = useGetClubCertificateTemplatesQuery(clubId, {
        skip: startTab !== "library",
    });
    const activityQuery = useGetCertificateTemplateActivityQuery(clubId, {
        skip: startTab !== "library",
    });
    const rankingsQuery = useGetCertificateTemplateRankingsQuery(clubId, {
        skip: startTab !== "library",
        refetchOnMountOrArgChange: 180,
    });

    const systemTemplates = useMemo(
        () =>
            uniqueTemplates(
                (systemTemplatesQuery.data ?? []).filter(
                    (template) => template.isSystem && template.status === "published"
                )
            ),
        [systemTemplatesQuery.data]
    );
    const clubTemplates = useMemo(
        () =>
            uniqueTemplates(
                (clubTemplatesQuery.data ?? []).filter(
                    (template) => !template.isSystem && template.clubId === clubId && template.status !== "archived"
                )
            ),
        [clubTemplatesQuery.data, clubId]
    );
    const systemLoading = systemTemplatesQuery.isLoading && !systemTemplatesQuery.data;
    const systemError = systemTemplatesQuery.isError && !systemTemplatesQuery.data;
    const clubLoading = clubTemplatesQuery.isLoading && !clubTemplatesQuery.data;
    const clubError = clubTemplatesQuery.isError && !clubTemplatesQuery.data;
    const activityLoading = activityQuery.isLoading && !activityQuery.data;
    const rankingsLoading = rankingsQuery.isLoading && !rankingsQuery.data;
    const overviewSettling = systemLoading || clubLoading || activityLoading || rankingsLoading;

    // Interactive Filters for System Template Library
    const [selectedCategory, setSelectedCategory] = useState<string>("all");

    const [browseAll, setBrowseAll] = useState(false);

    useEffect(() => {
        if (!scrollTarget || startTab !== "library") return;
        const frame = requestAnimationFrame(() => {
            if (browseAll) {
                setBrowseAll(false);
                return;
            }
            document.getElementById(scrollTarget.id)?.scrollIntoView({
                behavior: prefersReducedMotion ? "auto" : "smooth",
                block: "start",
            });
            if (!overviewSettling) {
                onScrollTargetHandled?.();
            }
        });
        return () => cancelAnimationFrame(frame);
    }, [scrollTarget, startTab, browseAll, overviewSettling, prefersReducedMotion, onScrollTargetHandled]);

    const activity: CertificateTemplateActivity = useMemo(
        () =>
            activityQuery.data ?? {
                recentlyViewedIds: [],
                recentlyUsedIds: [],
                usedOfficialIds: [],
            },
        [activityQuery.data]
    );
    const rankings: CertificateTemplateRankings = useMemo(
        () =>
            rankingsQuery.data ?? {
                trendingIds: [],
                popularIds: [],
            },
        [rankingsQuery.data]
    );
    const [localViewedIds, setLocalViewedIds] = useState<string[]>([]);
    const recentlyViewedIds = useMemo(
        () => [...new Set([...localViewedIds, ...activity.recentlyViewedIds])].slice(0, 10),
        [localViewedIds, activity.recentlyViewedIds]
    );
    const viewWrites = useRef(Promise.resolve());

    // Rename Modal state (Phase 8)
    const [renameModalTemplate, setRenameModalTemplate] = useState<CertificateTemplateRecord | null>(null);
    const [renameInput, setRenameInput] = useState("");
    const [isRenaming, setIsRenaming] = useState(false);

    // Preview Modal state
    const [previewTemplate, setPreviewTemplate] = useState<CertificateTemplateRecord | null>(null);
    const [sampleRecipientIndex, setSampleRecipientIndex] = useState(0);
    const previewDialog = useRef<HTMLDialogElement>(null);
    const previewTitleId = useId();
    useEffect(() => {
        const dialog = previewDialog.current;
        if (previewTemplate && dialog && !dialog.open) dialog.showModal();
    }, [previewTemplate]);

    const SAMPLE_RECIPIENTS = [
        { name: "Aarav Sharma", college: "Delhi Technological University", event: "National Hackathon Summit 2026" },
        { name: "Priya Lakshmi Nair", college: "Indian Institute of Technology, Bombay", event: "Annual Engineering Conclave" },
        { name: "Devansh Mehra", college: "Birla Institute of Technology & Science, Pilani", event: "Campus Builder Showcase" },
    ];

    // Background upload state
    const [uploadedFile, setUploadedFile] = useState<File | null>(null);
    const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [uploadOrientation, setUploadOrientation] = useState<"landscape" | "portrait">("landscape");
    const [uploadBackgroundFit, setUploadBackgroundFit] = useState<"cover" | "contain" | "stretch">("cover");
    const [uploadImageMeta, setUploadImageMeta] = useState<{
        width: number;
        height: number;
        format: string;
        sizeMb: string;
        aspectRatio: string;
    } | null>(null);
    const [hasFlattenedText, setHasFlattenedText] = useState(false);

    // Custom Canvas Dimensions Configurator
    const customTitleId = useId();
    const customWidthId = useId();
    const customHeightId = useId();
    const customBorderStyleId = useId();
    const customBorderWidthId = useId();
    const [customWidth, setCustomWidth] = useState<number>(842);
    const [customHeight, setCustomHeight] = useState<number>(595);
    const [customOrientation, setCustomOrientation] = useState<"landscape" | "portrait">("landscape");
    const [customBgColor, setCustomBgColor] = useState<string>("#FFFFFF");
    const [customBorderStyle, setCustomBorderStyle] = useState<"double" | "solid" | "ornate" | "modern" | "neo-brutalist" | "none">("double");
    const [customBorderWidth, setCustomBorderWidth] = useState<number>(6);
    const [customBorderColor, setCustomBorderColor] = useState<string>("#000000");
    const [customAccentColor, setCustomAccentColor] = useState<string>("#FFE566");
    const [customCertTitle, setCustomCertTitle] = useState<string>("CERTIFICATE OF APPRECIATION");

    // Aspect ratio calculation
    const customAspectRatioText = useMemo(() => {
        if (customHeight <= 0) return "1 : 1";
        const ratio = customWidth / customHeight;
        return `${ratio.toFixed(2)} : 1`;
    }, [customWidth, customHeight]);

    // Live custom design object for real-time SVG thumbnail rendering
    const liveCustomDesign: CertificateDesign = useMemo(() => {
        return {
            page: {
                width: customWidth,
                height: customHeight,
                orientation: customOrientation,
                unit: "pt",
            },
            background: {
                type: "color",
                color: customBgColor,
                borderStyle: customBorderStyle,
                borderWidth: customBorderWidth,
                borderColor: customBorderColor,
                accentColor: customAccentColor,
            },
            elements: [
                {
                    id: "c_title",
                    type: "static-text",
                    x: Math.round(customWidth * 0.1),
                    y: Math.round(customHeight * 0.14),
                    width: Math.round(customWidth * 0.8),
                    height: 44,
                    zIndex: 1,
                    text: customCertTitle || "CERTIFICATE OF RECOGNITION",
                    style: {
                        fontFamily: "Space Grotesk",
                        fontSize: Math.min(28, Math.round(customWidth / 28)),
                        fontWeight: "900",
                        color: customBorderColor,
                        textAlign: "center",
                    },
                },
                {
                    id: "c_name",
                    type: "dynamic-text",
                    x: Math.round(customWidth * 0.1),
                    y: Math.round(customHeight * 0.38),
                    width: Math.round(customWidth * 0.8),
                    height: 52,
                    zIndex: 2,
                    fieldKey: "recipient.name",
                    fallbackValue: "Aarav Sharma (Recipient Full Name)",
                    style: {
                        fontFamily: "Playfair Display",
                        fontSize: Math.min(34, Math.round(customWidth / 24)),
                        fontWeight: "bold",
                        color: customBorderColor,
                        textAlign: "center",
                    },
                },
                {
                    id: "c_qr",
                    type: "qr-code",
                    x: Math.round(customWidth * 0.08),
                    y: Math.round(customHeight - 90),
                    width: 50,
                    height: 50,
                    zIndex: 3,
                    fieldKey: "certificate.credentialCode",
                },
                {
                    id: "c_sig",
                    type: "signature",
                    x: Math.round(customWidth - 190),
                    y: Math.round(customHeight - 80),
                    width: 150,
                    height: 45,
                    zIndex: 4,
                    signerName: "Prof. Rajesh Verma",
                    signerTitle: "Faculty Coordinator",
                    style: {
                        borderColor: customBorderColor,
                        color: customBorderColor,
                    },
                },
            ],
        };
    }, [
        customWidth,
        customHeight,
        customOrientation,
        customBgColor,
        customBorderStyle,
        customBorderWidth,
        customBorderColor,
        customAccentColor,
        customCertTitle,
    ]);

    const loadClubTemplates = async () => {
        await Promise.all([clubTemplatesQuery.refetch(), activityQuery.refetch()]);
    };

    const openTemplate = (template: CertificateTemplateRecord) => {
        setSampleRecipientIndex(0);
        setPreviewTemplate(template);
        if (!template.isSystem) return;

        setLocalViewedIds((current) => [template.id, ...current.filter((id) => id !== template.id)].slice(0, 10));
        viewWrites.current = viewWrites.current
            .then(() => recordCertificateTemplateView(template.id, clubId))
            .then(({ recentlyViewedIds: updatedViewedIds }) => {
                dispatch(
                    clubCertificatesApi.util.updateQueryData("getCertificateTemplateActivity", clubId, (draft) => {
                        if (draft) draft.recentlyViewedIds = updatedViewedIds;
                    })
                );
            })
            .catch((error) => console.error("Could not save template view.", error));
    };

    const filteredSystemTemplates = useMemo(
        () => selectedCategory === "all"
            ? systemTemplates
            : systemTemplates.filter((template) => template.category === selectedCategory),
        [systemTemplates, selectedCategory],
    );

    // Handle "Use Template" for Built-in System Templates
    // Creates a club-owned editable copy, preserving the immutable system template!
    const handleUseSystemTemplate = async (tmpl: CertificateTemplateRecord) => {
        try {
            toast.info(`Opening "${tmpl.name}" in Certificate Studio…`);
            const cloned = await duplicateCertificateTemplate(tmpl.id, undefined, { clubId, reuseOfficial: true });
            dispatch(
                clubCertificatesApi.util.invalidateTags([
                    { type: "CertificateClubTemplates", id: clubId },
                    { type: "CertificateTemplateActivity", id: clubId },
                    { type: "CertificateTemplates", id: clubId },
                ])
            );
            toast.success(`Loaded "${cloned.name}" into Certificate Studio!`);
            onSelectTemplate(cloned.design, cloned.name, cloned.id);
        } catch (err: any) {
            console.error("Duplicate template error:", err);
            toast.error(err.message || "Failed to open this template.");
        }
    };

    // Duplicate action for Club Templates
    const handleDuplicateClubTemplate = async (tmplId: string) => {
        try {
            const copy = await duplicateCertificateTemplate(tmplId, undefined, { clubId });
            toast.success(`Created copy "${copy.name}".`);
            await loadClubTemplates();
        } catch (err: any) {
            toast.error(err.message || "Failed to duplicate template.");
        }
    };

    // Archive action for Club Templates (Screen Modal)
    const [templateToArchive, setTemplateToArchive] = useState<CertificateTemplateRecord | null>(null);
    const [isArchiving, setIsArchiving] = useState(false);

    const handleArchiveClubTemplate = (tmpl: CertificateTemplateRecord) => {
        setTemplateToArchive(tmpl);
    };

    const handleConfirmArchive = async () => {
        if (!templateToArchive) return;
        setIsArchiving(true);
        try {
            await archiveCertificateTemplate(templateToArchive.id, clubId);
            toast.success(`Template "${templateToArchive.name}" archived.`);
            await loadClubTemplates();
            setTemplateToArchive(null);
        } catch (err: any) {
            toast.error(err.message || "Failed to archive template.");
        } finally {
            setIsArchiving(false);
        }
    };

    // Rename handlers for Club Templates (Phase 8)
    const handleStartRename = (tmpl: CertificateTemplateRecord) => {
        setRenameModalTemplate(tmpl);
        setRenameInput(tmpl.name);
    };

    const handleSaveRename = async () => {
        if (!renameModalTemplate) return;
        const trimmed = renameInput.trim();
        if (!trimmed) {
            toast.error("Template name cannot be empty.");
            return;
        }
        if (trimmed === renameModalTemplate.name) {
            setRenameModalTemplate(null);
            return;
        }
        setIsRenaming(true);
        try {
            await renameCertificateTemplate(renameModalTemplate.id, trimmed, clubId);
            toast.success(`Template renamed to "${trimmed}".`);
            setRenameModalTemplate(null);
            await loadClubTemplates();
        } catch (err: any) {
            console.error("Rename template error:", err);
            toast.error(err.message || "Failed to rename template.");
        } finally {
            setIsRenaming(false);
        }
    };

    // Handle File Drop / Select for Background Upload
    const handleFileSelect = (file: File) => {
        const ext = file.name.split(".").pop()?.toLowerCase();

        // 1. Explicit format rejection guidance
        if (ext === "pdf") {
            toast.error(
                "PDF files cannot be used as an editable template. Please export your background as a high-resolution PNG or JPG from Canva, Figma, or Illustrator and re-upload."
            );
            return;
        }
        if (ext === "psd") {
            toast.error(
                "Photoshop (.psd) files cannot be used directly. Please export your background as a high-resolution PNG or JPG from Photoshop."
            );
            return;
        }
        if (ext === "ai") {
            toast.error(
                "Illustrator (.ai) files cannot be used directly. Please export as PNG, JPG, or sanitized SVG."
            );
            return;
        }
        if (ext === "docx" || ext === "doc") {
            toast.error(
                "Word documents cannot be used as certificate backgrounds. Please export your page/slide as PNG or JPG."
            );
        }
        if (ext === "html" || ext === "htm") {
            toast.error("HTML files are not supported as certificate backgrounds.");
            return;
        }
        if (!ext || !["png", "jpg", "jpeg", "svg"].includes(ext)) {
            toast.error(`Unsupported format ".${ext}". Please upload PNG, JPG, JPEG, or sanitized SVG.`);
            return;
        }

        // 2. Client-side size limit checks
        const isSvg = ext === "svg";
        const maxLimit = isSvg ? 2 * 1024 * 1024 : 10 * 1024 * 1024;
        if (file.size > maxLimit) {
            toast.error(`File is too large (maximum ${isSvg ? "2 MB for SVG" : "10 MB for raster images"}).`);
            return;
        }

        setUploadedFile(file);
        setUploadBackgroundFit("cover");
        const reader = new FileReader();
        reader.onload = (e) => {
            const dataUrl = e.target?.result as string;
            setUploadPreviewUrl(dataUrl);

            if (ext === "svg") {
                setUploadImageMeta({
                    width: 842,
                    height: 595,
                    format: "SVG",
                    sizeMb: (file.size / (1024 * 1024)).toFixed(2),
                    aspectRatio: "1.41:1 (Vector)",
                });
            } else {
                const img = new Image();
                img.onload = () => {
                    const w = img.naturalWidth || img.width;
                    const h = img.naturalHeight || img.height;
                    const ratio = (w / h).toFixed(2);
                    setUploadImageMeta({
                        width: w,
                        height: h,
                        format: ext.toUpperCase(),
                        sizeMb: (file.size / (1024 * 1024)).toFixed(2),
                        aspectRatio: `${ratio}:1`,
                    });
                    // Intelligently auto-match orientation
                    if (w < h) {
                        setUploadOrientation("portrait");
                    } else {
                        setUploadOrientation("landscape");
                    }
                };
                img.src = dataUrl;
            }
        };
        reader.readAsDataURL(file);
    };

    // Confirm upload background and open in visual editor
    const handleConfirmUpload = async () => {
        if (!uploadedFile) {
            toast.error("Please choose a certificate background image first.");
            return;
        }

        setIsUploading(true);
        try {
            const res = await uploadCertificateBackground(uploadedFile);
            toast.success("Background validated and uploaded successfully!");

            const width = uploadOrientation === "portrait" ? 595 : 842;
            const height = uploadOrientation === "portrait" ? 842 : 595;

            const elements: any[] = [];

            // If user indicated their background contains flattened text, pre-place an adjustable masking patch!
            if (hasFlattenedText) {
                elements.push({
                    id: `elem_${Date.now()}_mask_patch`,
                    type: "shape",
                    x: Math.round((width - 340) / 2),
                    y: Math.round(height * 0.38),
                    width: 340,
                    height: 65,
                    zIndex: 1,
                    style: {
                        backgroundColor: "#FFFFFF",
                        borderColor: "#000000",
                        borderWidth: 0,
                        borderRadius: 4,
                        opacity: 1,
                    },
                });
            }

            // Award Title
            elements.push({
                id: `elem_${Date.now()}_title`,
                type: "dynamic-text",
                fieldKey: "award.title",
                fallbackValue: "Certificate of Participation",
                x: 71,
                y: Math.round(height * 0.18),
                width: width - 142,
                height: 50,
                zIndex: 2,
                style: { fontSize: 30, fontWeight: "black", color: "#0F172A", textAlign: "center" },
            });

            // Recipient Name
            elements.push({
                id: `elem_${Date.now()}_recipient`,
                type: "dynamic-text",
                fieldKey: "recipient.name",
                fallbackValue: "Recipient Full Name",
                x: 71,
                y: Math.round(height * 0.38),
                width: width - 142,
                height: 55,
                zIndex: 3,
                style: { fontSize: 36, fontWeight: "black", color: "#0F172A", textAlign: "center" },
            });

            // Description Citation
            elements.push({
                id: `elem_${Date.now()}_desc`,
                type: "dynamic-text",
                fieldKey: "award.description",
                fallbackValue: "In recognition of verified active participation and excellence.",
                x: 100,
                y: Math.round(height * 0.54),
                width: width - 200,
                height: 50,
                zIndex: 2,
                style: { fontSize: 13, fontWeight: "normal", color: "#334155", textAlign: "center" },
            });

            // QR Code
            elements.push({
                id: `elem_${Date.now()}_qr`,
                type: "qr-code",
                fieldKey: "certificate.credentialCode",
                x: Math.round(width / 2 - 25),
                y: Math.round(height * 0.74),
                width: 50,
                height: 50,
                zIndex: 3,
            });

            const newDesign: CertificateDesign = {
                style: "modern",
                aspectRatio: uploadOrientation === "portrait" ? "1:1.414 (A4)" : "1.414:1 (A4)",
                page: {
                    width,
                    height,
                    orientation: uploadOrientation,
                    unit: "pt",
                },
                background: {
                    type: "image",
                    imageUrl: res.assetUrl,
                    fit: uploadBackgroundFit,
                    borderStyle: "none",
                },
                elements,
            };

            onSelectTemplate(newDesign, `Custom (${uploadedFile.name.replace(/\.[^/.]+$/, "")})`);
        } catch (err: any) {
            toast.error(err.message || "Failed to upload background.");
        } finally {
            setIsUploading(false);
        }
    };

    // Categories definition
    const CATEGORIES: {
        id: string;
        label: string;
        icon: LucideIcon;
        accentBg: string;
    }[] = [
        { id: "all", label: "All Templates", icon: LayoutGrid, accentBg: "#a2ff86" },
        { id: "event", label: "Event Certificates", icon: CalendarDays, accentBg: "#FFE566" },
        { id: "achievement", label: "Achievement & Winners", icon: Trophy, accentBg: "#FFDE59" },
        { id: "recognition", label: "Recognition & Honor", icon: Award, accentBg: "#FF90E8" },
        { id: "team", label: "Team Certificates", icon: Users, accentBg: "#70D6FF" },
        { id: "academic", label: "Academic & Professional", icon: GraduationCap, accentBg: "#A6E3E9" },
    ];

    const recommendations = useMemo(() => recommendTemplates(
        systemTemplates, recentlyViewedIds, activity.usedOfficialIds, rankings.popularIds, filteredSystemTemplates,
    ), [systemTemplates, recentlyViewedIds, activity.usedOfficialIds, rankings.popularIds, filteredSystemTemplates]);

    const recentlyUsedTemplates = useMemo(
        () => templatesById([...clubTemplates, ...systemTemplates], activity.recentlyUsedIds),
        [clubTemplates, systemTemplates, activity.recentlyUsedIds]
    );
    const recentlyViewedTemplates = useMemo(
        () => templatesById(systemTemplates, recentlyViewedIds).slice(0, 10),
        [systemTemplates, recentlyViewedIds]
    );
    const trendingTemplates = useMemo(
        () => templatesById(filteredSystemTemplates, rankings.trendingIds),
        [filteredSystemTemplates, rankings.trendingIds]
    );
    const popularTemplates = useMemo(
        () => templatesById(filteredSystemTemplates, rankings.popularIds),
        [filteredSystemTemplates, rankings.popularIds]
    );

    const paperSizes = (
        <CertificateCarousel title="Predefined paper sizes">
            {PREDEFINED_PAPER_SIZES.map((spec) => (
                <button
                    key={spec.id}
                    type="button"
                    onClick={() => onSelectTemplate(createBlankPaperDesign(spec), `Blank ${spec.name}`)}
                    className="group flex w-64 max-w-[90%] shrink-0 snap-start cursor-pointer flex-col gap-3 self-stretch rounded-xl border-2 border-black bg-white p-4 text-left shadow-[3px_3px_0px_#000] transition-colors hover:bg-[#FAF6EE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black sm:w-72"
                >
                    <span className="flex h-24 w-full items-center justify-center rounded-lg border border-black/20 bg-[#F5F1E6]">
                        <span
                            className="flex h-16 items-center justify-center rounded border-2 border-black bg-white px-1 text-[9px] font-black"
                            style={{ aspectRatio: `${spec.width} / ${spec.height}` }}
                        >
                            {spec.aspectRatio}
                        </span>
                    </span>
                    <span className="space-y-1">
                        <span className="block text-sm font-black">{spec.name}</span>
                        <span className="block font-mono text-xs font-bold text-neutral-600">{spec.width} × {spec.height} pt</span>
                        <span className="block text-xs text-neutral-600">{spec.description}</span>
                    </span>
                    <span className="mt-auto flex w-full items-center gap-1 border-t border-black/10 pt-2 text-xs font-black group-hover:underline">
                        Open canvas <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                </button>
            ))}
        </CertificateCarousel>
    );

    return (
        <div className="space-y-6">
            {startTab !== "library" && (
                <button type="button" onClick={onBackToLibrary} className="rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black shadow-[2px_2px_0px_#000] hover:bg-[#FFE566]">
                    Back to templates
                </button>
            )}

            {startTab === "library" && (
                <div id="certificate-template-overview" className="min-w-0 space-y-8">
                    {!browseAll && (
                        <ContinueDesigning
                            templates={clubTemplates}
                            onOpen={openTemplate}
                            isLoading={clubLoading}
                            hasError={clubError}
                            onRetry={() => void clubTemplatesQuery.refetch()}
                        />
                    )}

                    <section aria-label="Browse certificate categories" className="grid w-full grid-cols-2 gap-3 pr-1 pb-1 sm:grid-cols-3 sm:grid-flow-col sm:grid-rows-2">
                        {CATEGORIES.map((category) => {
                            const Icon = category.icon;
                            const isSelected = selectedCategory === category.id;
                            return (
                                <motion.button
                                    key={category.id}
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() => setSelectedCategory(category.id)}
                                    initial={false}
                                    whileHover={prefersReducedMotion ? undefined : { y: -2, scale: 1.01 }}
                                    whileTap={prefersReducedMotion ? undefined : { y: 1, scale: 0.985 }}
                                    transition={
                                        prefersReducedMotion
                                            ? { duration: 0 }
                                            : { type: "spring", stiffness: 420, damping: 28, mass: 0.7 }
                                    }
                                    className={`group relative overflow-hidden min-h-14 min-w-0 cursor-pointer rounded-xl border-2 border-black px-2.5 py-2.5 text-left text-xs font-black leading-tight text-black shadow-[3px_3px_0px_#000] transition-[background-color,box-shadow] duration-150 sm:px-3.5 sm:text-sm lg:min-h-16 lg:text-base flex items-center gap-2.5 ${
                                        isSelected
                                            ? "bg-[#a2ff86] shadow-[4px_4px_0px_#000]"
                                            : "bg-white hover:bg-[#FAF6EE] hover:shadow-[4px_4px_0px_#000]"
                                    }`}
                                >
                                    {!prefersReducedMotion && (
                                        <span
                                            aria-hidden="true"
                                            className="pointer-events-none absolute inset-y-0 -left-full w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/55 to-transparent transition-transform duration-500 ease-out group-hover:translate-x-[320%]"
                                        />
                                    )}
                                    <span
                                        className="relative z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-black shadow-[1.5px_1.5px_0px_#000] transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-6 sm:h-9 sm:w-9"
                                        style={{
                                            backgroundColor: isSelected ? "#FFFFFF" : category.accentBg,
                                        }}
                                    >
                                        <Icon className="h-4 w-4 stroke-[2.4] text-black sm:h-[18px] sm:w-[18px]" />
                                    </span>
                                    <span className="relative z-10 min-w-0 flex-1 leading-tight">
                                        {category.label}
                                    </span>
                                </motion.button>
                            );
                        })}
                    </section>

                    <CertificateTemplateGallery
                        browseAll={browseAll}
                        onBrowseChange={setBrowseAll}
                        recommendations={recommendations}
                        recommendationsLoading={systemLoading}
                        recommendationsError={systemError}
                        onRetryRecommendations={() => void systemTemplatesQuery.refetch()}
                        afterRecommendations={paperSizes}
                        recentlyViewed={recentlyViewedTemplates}
                        recentlyViewedLoading={activityLoading || (recentlyViewedIds.length > 0 && systemLoading)}
                        recentlyUsed={recentlyUsedTemplates}
                        recentlyUsedLoading={activityLoading || (activity.recentlyUsedIds.length > 0 && (clubLoading || systemLoading))}
                        trending={trendingTemplates}
                        trendingLoading={rankingsLoading || (rankings.trendingIds.length > 0 && systemLoading)}
                        popular={popularTemplates}
                        popularLoading={rankingsLoading || (rankings.popularIds.length > 0 && systemLoading)}
                        onOpen={openTemplate}
                    />

                    {!browseAll && (
                        <div id="reusable-design-presets" className="scroll-mt-6 space-y-8">
                            <CertificateCarousel title="Reusable design presets">
                                {SCRATCH_DESIGN_PRESETS.map((preset) => {
                                    const isPortrait = preset.design.page?.orientation === "portrait";
                                    return (
                                        <div
                                            key={preset.id}
                                            className="group flex w-72 max-w-[90%] shrink-0 snap-start flex-col justify-between self-stretch overflow-hidden rounded-xl border-2 border-black bg-white shadow-[3px_3px_0px_#000] transition-shadow hover:shadow-[5px_5px_0px_#000] sm:w-80"
                                        >
                                            <div className="flex items-center justify-between border-b-2 border-black bg-[#FAF6EE] px-3.5 py-2.5">
                                                <span className="rounded bg-black px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#FFE566]">
                                                    {preset.badge}
                                                </span>
                                                <span className="text-[10px] font-bold uppercase text-neutral-500">
                                                    {preset.design.page?.orientation || "landscape"}
                                                </span>
                                            </div>

                                            <div className="flex h-44 items-center justify-center border-b-2 border-black bg-neutral-50 p-3">
                                                <div
                                                    className={`${isPortrait ? "w-[106px]" : "w-[224px]"} overflow-hidden rounded-lg border-2 border-black shadow-[2px_2px_0px_#000] transition-transform group-hover:scale-[1.02]`}
                                                >
                                                    <CertificateThumbnailPreview
                                                        design={preset.design}
                                                        sampleRecipientName="Aarav Sharma"
                                                        sampleCollege="Delhi Technological University"
                                                        sampleEventTitle="National HackSphere 2026"
                                                    />
                                                </div>
                                            </div>

                                            <div className="flex flex-1 flex-col justify-between space-y-3 p-4">
                                                <div className="space-y-1">
                                                    <h3 className="text-sm font-black text-black">
                                                        {preset.title}
                                                    </h3>
                                                    <p className="text-xs font-medium leading-relaxed text-neutral-600">
                                                        {preset.description}
                                                    </p>
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => onSelectTemplate(preset.design, preset.title)}
                                                    className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border-2 border-black bg-[#FFE566] py-2.5 text-xs font-black shadow-[2px_2px_0px_#000] transition-transform hover:bg-[#FDD835] active:translate-x-0.5 active:translate-y-0.5"
                                                >
                                                    <span>Use This Preset</span>
                                                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </CertificateCarousel>

                            {/* Custom Dimensions & Live Canvas Preview */}
                            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                                {/* Left Configurator Form (7 cols) */}
                                <div className="space-y-5 rounded-2xl border-3 border-black bg-white p-6 shadow-[4px_4px_0px_#000] lg:col-span-7">
                                    <div>
                                        <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-wider text-black">
                                            <Sliders aria-hidden="true" className="h-4 w-4 text-black" />
                                            <span>Canvas Dimensions &amp; Geometry</span>
                                        </h3>
                                        <p className="mt-0.5 text-xs font-medium text-neutral-600">
                                            Configure custom width, height, paper orientation, background and frame styling.
                                        </p>
                                    </div>

                                    <div>
                                        <label htmlFor={customTitleId} className="mb-1 block text-xs font-bold text-neutral-700">
                                            Initial Certificate Title
                                        </label>
                                        <input
                                            id={customTitleId}
                                            type="text"
                                            value={customCertTitle}
                                            onChange={(e) => setCustomCertTitle(e.target.value)}
                                            className="w-full rounded-xl border-2 border-black bg-white p-2.5 text-xs font-bold shadow-inner"
                                            placeholder="e.g. CERTIFICATE OF APPRECIATION"
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                                        <div>
                                            <div className="mb-1 flex items-center justify-between">
                                                <label htmlFor={customWidthId} className="text-xs font-bold text-neutral-700">
                                                    Width (pt)
                                                </label>
                                                <span className="font-mono text-[10px] text-neutral-500">400 &ndash; 2000</span>
                                            </div>
                                            <input
                                                id={customWidthId}
                                                type="number"
                                                min={400}
                                                max={2000}
                                                value={customWidth}
                                                onChange={(e) => {
                                                    const val = Math.max(400, Math.min(2000, Number(e.target.value) || 842));
                                                    setCustomWidth(val);
                                                    if (val > customHeight) setCustomOrientation("landscape");
                                                    else if (val < customHeight) setCustomOrientation("portrait");
                                                }}
                                                className="w-full rounded-xl border-2 border-black bg-white p-2.5 font-mono text-xs font-black"
                                            />
                                        </div>

                                        <div>
                                            <div className="mb-1 flex items-center justify-between">
                                                <label htmlFor={customHeightId} className="text-xs font-bold text-neutral-700">
                                                    Height (pt)
                                                </label>
                                                <span className="font-mono text-[10px] text-neutral-500">400 &ndash; 2000</span>
                                            </div>
                                            <input
                                                id={customHeightId}
                                                type="number"
                                                min={400}
                                                max={2000}
                                                value={customHeight}
                                                onChange={(e) => {
                                                    const val = Math.max(400, Math.min(2000, Number(e.target.value) || 595));
                                                    setCustomHeight(val);
                                                    if (customWidth > val) setCustomOrientation("landscape");
                                                    else if (customWidth < val) setCustomOrientation("portrait");
                                                }}
                                                className="w-full rounded-xl border-2 border-black bg-white p-2.5 font-mono text-xs font-black"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between rounded-xl border-2 border-black bg-[#FAF6EE] p-3 text-xs">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-neutral-700">Aspect Ratio:</span>
                                            <span className="rounded border border-black bg-white px-2 py-0.5 font-mono font-black text-black">
                                                {customAspectRatioText}
                                            </span>
                                            <span className="ml-2 font-bold text-neutral-700">Orientation:</span>
                                            <span className="font-black capitalize text-black">
                                                {customOrientation}
                                            </span>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                const w = customWidth;
                                                const h = customHeight;
                                                setCustomWidth(h);
                                                setCustomHeight(w);
                                                setCustomOrientation(h > w ? "landscape" : "portrait");
                                            }}
                                            className="flex cursor-pointer items-center gap-1.5 rounded-lg border-2 border-black bg-white px-3 py-1.5 text-[11px] font-black shadow-[1.5px_1.5px_0px_#000] hover:bg-neutral-100"
                                            title="Swap width and height"
                                        >
                                            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5 text-black" />
                                            <span>Swap Orientation</span>
                                        </button>
                                    </div>

                                    <div className="space-y-2 border-t border-black/10 pt-4">
                                        <label className="block text-xs font-bold text-neutral-700">
                                            Background Color
                                        </label>
                                        <div className="flex flex-wrap items-center gap-2">
                                            {[
                                                { label: "Pure White", color: "#FFFFFF" },
                                                { label: "Ivory Parchment", color: "#FAF6EE" },
                                                { label: "Soft Cloud", color: "#F8FAFC" },
                                                { label: "Canary Yellow", color: "#FFE566" },
                                                { label: "Mint Fresh", color: "#DCFCE7" },
                                                { label: "Lavender", color: "#F3E8FF" },
                                                { label: "Obsidian Dark", color: "#0F172A" },
                                            ].map((swatch) => (
                                                <button
                                                    key={swatch.color}
                                                    type="button"
                                                    onClick={() => setCustomBgColor(swatch.color)}
                                                    className={`h-7 w-7 cursor-pointer rounded-lg border-2 border-black transition-transform ${
                                                        customBgColor === swatch.color
                                                            ? "scale-110 shadow-[2px_2px_0px_#000] ring-2 ring-blue-600 ring-offset-1"
                                                            : "hover:scale-105"
                                                    }`}
                                                    style={{ backgroundColor: swatch.color }}
                                                    title={swatch.label}
                                                    aria-label={swatch.label}
                                                />
                                            ))}

                                            <div className="ml-2">
                                                <NeoColorPicker
                                                    value={customBgColor}
                                                    onChange={(color) => setCustomBgColor(color)}
                                                    size="sm"
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="space-y-3 border-t border-black/10 pt-4">
                                        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                                            <div>
                                                <label htmlFor={customBorderStyleId} className="mb-1 block text-xs font-bold text-neutral-700">
                                                    Decorative Border Style
                                                </label>
                                                <NeoSelect
                                                    id={customBorderStyleId}
                                                    value={customBorderStyle}
                                                    onChange={(val) => setCustomBorderStyle(val as typeof customBorderStyle)}
                                                    className="w-full"
                                                    size="sm"
                                                >
                                                    <option value="double">Classic Double Frame</option>
                                                    <option value="solid">Bold Solid Frame</option>
                                                    <option value="ornate">Gold / Ornate Corners Frame</option>
                                                    <option value="modern">Modern Top Accent Bar</option>
                                                    <option value="neo-brutalist">Neo-Brutalist High-Contrast</option>
                                                    <option value="none">No Border (Full Bleed)</option>
                                                </NeoSelect>
                                            </div>

                                            <div>
                                                <div className="mb-1 flex items-center justify-between">
                                                    <label htmlFor={customBorderWidthId} className="text-xs font-bold text-neutral-700">
                                                        Border Width
                                                    </label>
                                                    <span className="font-mono text-xs font-bold text-black">{customBorderWidth} pt</span>
                                                </div>
                                                <input
                                                    id={customBorderWidthId}
                                                    type="range"
                                                    min={1}
                                                    max={20}
                                                    value={customBorderWidth}
                                                    onChange={(e) => setCustomBorderWidth(Number(e.target.value))}
                                                    className="w-full cursor-pointer accent-black"
                                                />
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                                            <div>
                                                <NeoColorPicker
                                                    value={customBorderColor}
                                                    onChange={(color) => setCustomBorderColor(color)}
                                                    label="Border Color"
                                                    className="w-full"
                                                />
                                            </div>

                                            <div>
                                                <NeoColorPicker
                                                    value={customAccentColor}
                                                    onChange={(color) => setCustomAccentColor(color)}
                                                    label="Accent Color"
                                                    className="w-full"
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="pt-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onSelectTemplate(liveCustomDesign, customCertTitle || "Custom Blank Certificate");
                                            }}
                                            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-3 border-black bg-[#a2ff86] py-3 text-sm font-black shadow-[3px_3px_0px_#000] transition-transform hover:bg-[#8ee673] active:translate-x-0.5 active:translate-y-0.5"
                                        >
                                            <span>Launch Custom Blank Canvas</span>
                                            <ArrowRight aria-hidden="true" className="h-4 w-4" />
                                        </button>
                                    </div>
                                </div>

                                {/* Right Live Preview Box (5 cols) */}
                                <div className="space-y-4 rounded-2xl border-3 border-black bg-white p-6 shadow-[4px_4px_0px_#000] lg:sticky lg:top-6 lg:col-span-5">
                                    <div className="flex items-center justify-between border-b-2 border-black/10 pb-2">
                                        <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-black">
                                            <Eye aria-hidden="true" className="h-3.5 w-3.5 text-black" />
                                            <span>Live Canvas Preview</span>
                                        </h3>
                                        <span className="font-mono text-[10px] font-bold text-neutral-500">
                                            {customWidth} &times; {customHeight} pt
                                        </span>
                                    </div>

                                    <div className="flex items-center justify-center overflow-hidden rounded-xl border-2 border-black bg-[#FAF6EE] p-4">
                                        <div className="w-full max-w-[340px] overflow-hidden rounded border-2 border-black shadow-[3px_3px_0px_#000]">
                                            <CertificateThumbnailPreview
                                                design={liveCustomDesign}
                                                sampleRecipientName="Aarav Sharma"
                                                sampleCollege="Delhi Technological University"
                                                sampleEventTitle="National HackSphere 2026"
                                            />
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 text-[11px] font-bold">
                                        <div className="rounded-lg border border-neutral-300 bg-neutral-100 p-2">
                                            <div className="text-[10px] text-neutral-500">Border Style</div>
                                            <div className="uppercase text-black">{customBorderStyle}</div>
                                        </div>
                                        <div className="rounded-lg border border-neutral-300 bg-neutral-100 p-2">
                                            <div className="text-[10px] text-neutral-500">Ratio &amp; Format</div>
                                            <div className="text-black">{customAspectRatioText} ({customOrientation})</div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* OPTION 2: UPLOAD CERTIFICATE DESIGN */}
            {/* ================================================================ */}
            {startTab === "upload" && (
                <div className="p-6 sm:p-8 bg-white rounded-2xl border-4 border-black shadow-[6px_6px_0px_#000] w-full space-y-6">
                    {/* 3.2 Upload Guidance Header */}
                    <div className="space-y-3">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#FFE566] border-2 border-black text-xs font-black text-black">
                            <Sparkles className="w-4 h-4" />
                            <span>Prepare Your Certificate Design</span>
                        </div>
                        <h3 className="text-xl sm:text-2xl font-black text-black">
                            Upload Custom Background Artwork
                        </h3>
                        <div className="p-4 rounded-xl border-2 border-black bg-[#FAF6EE] space-y-2">
                            <p className="text-xs sm:text-sm text-neutral-800 font-bold leading-relaxed">
                                &ldquo;For the best result, upload your certificate background without recipient names, dates, positions or other information that needs to change for each recipient.&rdquo;
                            </p>
                            <p className="text-xs text-neutral-600 font-medium">
                                Orbix will automatically overlay editable dynamic text layers, authorized faculty signatures, and verifiable QR security tokens directly on top of your background design.
                            </p>
                        </div>
                    </div>

                    {/* Do's and Don'ts Visual Summary */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3.5 rounded-xl border-2 border-emerald-600 bg-emerald-50/70 space-y-1.5">
                            <div className="font-black text-emerald-900 flex items-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                <span>What to include in background:</span>
                            </div>
                            <ul className="text-neutral-700 space-y-1 list-disc pl-4 text-[11px] font-medium">
                                <li>Club branding, crests, logos & watermarks</li>
                                <li>Decorative borders, frames & ribbon artwork</li>
                                <li>Fixed headers (e.g. &ldquo;CERTIFICATE OF COMPLETION&rdquo;)</li>
                                <li>Institutional signatures or official seal graphics</li>
                            </ul>
                        </div>

                        <div className="p-3.5 rounded-xl border-2 border-amber-600 bg-amber-50/70 space-y-1.5">
                            <div className="font-black text-amber-900 flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4 text-amber-600" />
                                <span>What to leave blank:</span>
                            </div>
                            <ul className="text-neutral-700 space-y-1 list-disc pl-4 text-[11px] font-medium">
                                <li>Recipient student names (Jane Doe, Aarav Sharma)</li>
                                <li>Issue dates & dynamic timestamps</li>
                                <li>Event positions, ranks & project titles</li>
                                <li>Verification QR code areas (Orbix places these)</li>
                            </ul>
                        </div>
                    </div>

                    {/* Format and Upload Bounds Specification */}
                    <div className="p-3.5 rounded-xl border-2 border-black bg-white flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2">
                            <span className="font-black text-black">Supported Formats:</span>
                            <span className="px-2 py-0.5 rounded-md bg-[#FFE566] border border-black font-black text-[10px]">
                                PNG (≤10 MB)
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-[#FFE566] border border-black font-black text-[10px]">
                                JPG / JPEG (≤10 MB)
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-[#FFE566] border border-black font-black text-[10px]">
                                Sanitized SVG (≤2 MB)
                            </span>
                        </div>
                        <div className="text-[11px] font-bold text-neutral-500">
                            Resolution: 400×300 px to 5000×5000 px
                        </div>
                    </div>

                    {/* Orientation & Background Fit Selectors */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Orientation Selector */}
                        <div>
                            <label className="text-xs font-black text-black block mb-1.5">
                                Page Orientation
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setUploadOrientation("landscape")}
                                    className={`py-2 px-3 rounded-xl border-2 border-black text-xs font-black text-center transition-all ${
                                        uploadOrientation === "landscape"
                                            ? "bg-[#a2ff86] shadow-[2px_2px_0px_#000]"
                                            : "bg-white hover:bg-neutral-100"
                                    }`}
                                >
                                    Landscape (842×595 pt)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setUploadOrientation("portrait")}
                                    className={`py-2 px-3 rounded-xl border-2 border-black text-xs font-black text-center transition-all ${
                                        uploadOrientation === "portrait"
                                            ? "bg-[#a2ff86] shadow-[2px_2px_0px_#000]"
                                            : "bg-white hover:bg-neutral-100"
                                    }`}
                                >
                                    Portrait (595×842 pt)
                                </button>
                            </div>
                        </div>

                        {/* Background Fit Selector (Cover / Contain / Stretch) */}
                        <div>
                            <label className="text-xs font-black text-black block mb-1.5">
                                Background Fit Mode
                            </label>
                            <div className="grid grid-cols-3 gap-2">
                                {[
                                    { id: "cover", label: "Cover (Fill)", desc: "Trim excess margin" },
                                    { id: "contain", label: "Contain (Fit)", desc: "Fit entire artwork" },
                                    { id: "stretch", label: "Stretch", desc: "Fill canvas edges" },
                                ].map((fit) => (
                                    <button
                                        key={fit.id}
                                        type="button"
                                        onClick={() => setUploadBackgroundFit(fit.id as any)}
                                        className={`py-2 px-2 rounded-xl border-2 border-black text-[11px] font-black text-center transition-all ${
                                            uploadBackgroundFit === fit.id
                                                ? "bg-[#FFE566] shadow-[2px_2px_0px_#000]"
                                                : "bg-white hover:bg-neutral-100"
                                        }`}
                                        title={fit.desc}
                                    >
                                        {fit.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Drag and Drop Zone */}
                    <div
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                            e.preventDefault();
                            if (e.dataTransfer.files?.[0]) {
                                handleFileSelect(e.dataTransfer.files[0]);
                            }
                        }}
                        className={`p-6 sm:p-8 rounded-2xl border-3 border-dashed border-black/50 hover:border-black bg-[#FAF6EE] flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                            uploadedFile ? "border-solid bg-white shadow-inner" : ""
                        }`}
                        onClick={() => {
                            if (!uploadedFile) document.getElementById("cert-bg-file-input")?.click();
                        }}
                    >
                        <input
                            id="cert-bg-file-input"
                            type="file"
                            accept=".png,.jpg,.jpeg,.svg"
                            className="hidden"
                            onChange={(e) => {
                                if (e.target.files?.[0]) handleFileSelect(e.target.files[0]);
                            }}
                        />

                        {uploadPreviewUrl ? (
                            <div className="space-y-4 w-full max-w-lg mx-auto">
                                {/* Preview locked to exact certificate dimensions so no excess grey space surrounds fitted artwork */}
                                <div
                                    className={`mx-auto w-full rounded-xl border-2 border-black bg-white relative overflow-hidden shadow-[3px_3px_0px_#000] ${
                                        uploadOrientation === "portrait" ? "max-w-[212px]" : "max-w-[360px]"
                                    }`}
                                    style={{
                                        aspectRatio: uploadOrientation === "portrait" ? "595 / 842" : "842 / 595",
                                    }}
                                >
                                    <img
                                        src={uploadPreviewUrl}
                                        alt="Uploaded background preview"
                                        className={`block w-full h-full ${
                                            uploadBackgroundFit === "contain"
                                                ? "object-contain"
                                                : uploadBackgroundFit === "stretch"
                                                ? "object-fill"
                                                : "object-cover"
                                        }`}
                                    />
                                </div>

                                {/* Metadata Pill Badges */}
                                <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold">
                                    <span className="px-2.5 py-1 rounded-lg bg-neutral-100 border border-black text-black">
                                        {uploadedFile?.name}
                                    </span>
                                    {uploadImageMeta && (
                                        <>
                                            <span className="px-2 py-1 rounded-lg bg-[#a2ff86] border border-black text-black font-black">
                                                {uploadImageMeta.format} · {uploadImageMeta.sizeMb} MB
                                            </span>
                                            <span className="px-2 py-1 rounded-lg bg-[#FAF6EE] border border-black text-neutral-800">
                                                {uploadImageMeta.width} × {uploadImageMeta.height} px
                                            </span>
                                            <span className="px-2 py-1 rounded-lg bg-white border border-black text-neutral-700">
                                                Ratio: {uploadImageMeta.aspectRatio}
                                            </span>
                                        </>
                                    )}
                                </div>

                                {/* Action Buttons on Uploaded File */}
                                <div className="flex items-center justify-center gap-3 pt-1">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            document.getElementById("cert-bg-file-input")?.click();
                                        }}
                                        className="px-3 py-1.5 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5"
                                    >
                                        <RefreshCw className="w-3.5 h-3.5" />
                                        <span>Replace Image</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setUploadedFile(null);
                                            setUploadPreviewUrl(null);
                                            setUploadImageMeta(null);
                                            setUploadBackgroundFit("cover");
                                        }}
                                        className="px-3 py-1.5 rounded-xl border-2 border-black bg-white hover:bg-red-50 text-red-600 text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>Remove</span>
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                <div className="w-14 h-14 rounded-2xl bg-white border-3 border-black flex items-center justify-center mx-auto shadow-[3px_3px_0px_#000]">
                                    <UploadCloud className="w-7 h-7 text-black stroke-[2.5]" />
                                </div>
                                <div className="space-y-1">
                                    <div className="text-sm font-black text-black">
                                        Drag & drop your certificate background here
                                    </div>
                                    <div className="text-xs text-neutral-600 font-bold">
                                        or click to browse files from your computer
                                    </div>
                                </div>
                                <div className="inline-block px-3 py-1 rounded-lg bg-neutral-100 border border-black/30 text-[10px] font-bold text-neutral-600">
                                    Supports PNG, JPG, JPEG (up to 10 MB) or clean SVG (up to 2 MB)
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 3.4 Flattened Existing Certificates Handling Card */}
                    <div className="p-4 rounded-2xl border-3 border-black bg-[#FAF6EE] space-y-3">
                        <div className="flex items-start gap-2.5">
                            <Info className="w-4 h-4 text-black shrink-0 mt-0.5" />
                            <div className="space-y-1">
                                <h4 className="font-black text-xs sm:text-sm text-black">
                                    Already have a flattened certificate with names/dates in the background?
                                </h4>
                                <p className="text-[11px] text-neutral-700 leading-relaxed font-medium">
                                    Uploading an image with text baked into the pixels cannot reliably make the text editable or reconstruct the background behind it. We never promise fake automatic text reconstruction. You have two options:
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                            <div className="p-3 rounded-xl border-2 border-black bg-white space-y-1">
                                <div className="font-black text-black flex items-center gap-1.5">
                                    <span className="w-5 h-5 rounded-full bg-[#FFE566] border border-black flex items-center justify-center text-[10px] font-black">1</span>
                                    <span>Option A (Clean Export)</span>
                                </div>
                                <p className="text-[11px] text-neutral-600 font-medium">
                                    Return to Canva, Photoshop, Figma, or PowerPoint. Hide the recipient name and date layers, then export a clean background image.
                                </p>
                            </div>

                            <div className="p-3 rounded-xl border-2 border-black bg-white space-y-1">
                                <div className="font-black text-black flex items-center gap-1.5">
                                    <span className="w-5 h-5 rounded-full bg-[#a2ff86] border border-black flex items-center justify-center text-[10px] font-black">2</span>
                                    <span>Option B (Mask & Overlay)</span>
                                </div>
                                <p className="text-[11px] text-neutral-600 font-medium">
                                    Use Orbix&apos;s Masking Patch tool to cover the old dynamic text with an adjustable background patch, then overlay dynamic tokens on top.
                                </p>
                            </div>
                        </div>

                        {/* Checkbox for auto-placing a masking patch */}
                        <div className="pt-1">
                            <NeoCheckbox
                                checked={hasFlattenedText}
                                onCheckedChange={(checked) => setHasFlattenedText(checked)}
                                colorScheme="yellow"
                                size="sm"
                                label="My background has flattened names/dates — automatically add a Masking Patch over the recipient name line"
                                labelClassName="text-xs font-bold text-black"
                            />
                        </div>
                    </div>

                    {/* Submit and Action Buttons */}
                    <div className="flex items-center justify-end gap-3 pt-2">
                        <button
                            type="button"
                            onClick={() => {
                                setUploadedFile(null);
                                setUploadPreviewUrl(null);
                                setUploadImageMeta(null);
                                setUploadOrientation("landscape");
                                setUploadBackgroundFit("cover");
                                setHasFlattenedText(false);
                            }}
                            className="px-4 py-2.5 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-xs font-bold"
                        >
                            Reset
                        </button>

                        <button
                            type="button"
                            onClick={handleConfirmUpload}
                            disabled={!uploadedFile || isUploading}
                            className="px-6 py-2.5 rounded-xl border-2 border-black bg-[#a2ff86] hover:bg-[#8ee673] disabled:opacity-40 text-xs sm:text-sm font-black shadow-[3px_3px_0px_#000] flex items-center gap-2 transition-transform active:translate-x-0.5 active:translate-y-0.5"
                        >
                            <span>{isUploading ? "Validating & Uploading..." : "Open in Design Editor"}</span>
                            <ArrowRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            )}

            {/* ================================================================ */}
            {/* RENAME TEMPLATE MODAL (PHASE 8) */}
            {/* ================================================================ */}
            {renameModalTemplate && (
                <div
                    className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
                    onClick={() => setRenameModalTemplate(null)}
                >
                    <div
                        className="bg-white rounded-3xl border-4 border-black shadow-[8px_8px_0px_#000] w-full max-w-md p-6 space-y-4 relative"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b-2 border-black/10 pb-3">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-lg bg-[#FFE566] border-2 border-black flex items-center justify-center shadow-[1px_1px_0px_#000]">
                                    <Edit3 className="w-4 h-4 text-black" />
                                </div>
                                <h3 className="text-base font-black text-black">Rename Template</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setRenameModalTemplate(null)}
                                className="w-8 h-8 rounded-lg border-2 border-black bg-[#FAF6EE] hover:bg-neutral-200 flex items-center justify-center font-black"
                            >
                                <X className="w-4 h-4 text-black" />
                            </button>
                        </div>

                        <div className="space-y-3">
                            <div>
                                <label className="text-[11px] font-black uppercase tracking-wider text-neutral-600 block mb-1">
                                    Template Name
                                </label>
                                <input
                                    type="text"
                                    value={renameInput}
                                    onChange={(e) => setRenameInput(e.target.value)}
                                    placeholder="Enter template name..."
                                    className="w-full px-3.5 py-2.5 rounded-xl border-2 border-black text-sm font-bold bg-[#FAF6EE] focus:outline-none"
                                    autoFocus
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") handleSaveRename();
                                        if (e.key === "Escape") setRenameModalTemplate(null);
                                    }}
                                />
                            </div>

                            <div className="p-3 rounded-xl bg-neutral-100 border border-neutral-300 text-xs space-y-1">
                                <div className="flex justify-between text-neutral-600">
                                    <span>Version:</span>
                                    <strong className="text-black">v{renameModalTemplate.version}</strong>
                                </div>
                                <div className="flex justify-between text-neutral-600">
                                    <span>Total Issued:</span>
                                    <strong className="text-emerald-700">{renameModalTemplate.usageCount || 0} credentials</strong>
                                </div>
                                <p className="text-[10px] text-neutral-500 pt-1">
                                    Renaming updates the template catalog title for your club without affecting verified credentials.
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t-2 border-black/10">
                            <button
                                type="button"
                                onClick={() => setRenameModalTemplate(null)}
                                className="px-4 py-2 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-xs font-bold"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={isRenaming || !renameInput.trim()}
                                onClick={handleSaveRename}
                                className="px-5 py-2 rounded-xl border-2 border-black bg-[#FFE566] hover:bg-[#ebd04e] text-xs font-black shadow-[2px_2px_0px_#000] disabled:opacity-50 flex items-center gap-1.5"
                            >
                                {isRenaming ? (
                                    <>
                                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                        <span>Saving...</span>
                                    </>
                                ) : (
                                    <>
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Save Name</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ================================================================ */}
            {/* HIGH-FIDELITY PREVIEW MODAL */}
            {/* ================================================================ */}
            {previewTemplate && (
                <dialog
                    ref={previewDialog}
                    aria-labelledby={previewTitleId}
                    className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto rounded-3xl border-0 bg-white p-0 backdrop:bg-black/60"
                    onClose={() => setPreviewTemplate(null)}
                    onClick={(event) => {
                        if (event.target === event.currentTarget) setPreviewTemplate(null);
                    }}
                >
                    <div
                        className="bg-white rounded-3xl border-4 border-black shadow-[8px_8px_0px_#000] w-full max-w-4xl p-6 sm:p-8 space-y-6 relative"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="flex items-center justify-between border-b-2 border-black/10 pb-4">
                            <div>
                                <div className="flex items-center gap-2 mb-1">
                                    <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500">
                                        High-Fidelity Certificate Preview
                                    </span>
                                    {previewTemplate.isSystem ? (
                                        <span className="px-2 py-0.5 rounded-full bg-neutral-100 border border-black/30 text-[10px] font-black text-neutral-800 flex items-center gap-1">
                                            <Lock className="w-2.5 h-2.5 text-neutral-600" /> Orbix System (Immutable)
                                        </span>
                                    ) : (
                                        <span className="px-2 py-0.5 rounded-full bg-[#FFE566] border border-black/30 text-[10px] font-black text-black">
                                            Club Template
                                        </span>
                                    )}
                                </div>
                                <h3 id={previewTitleId} className="text-xl sm:text-2xl font-black text-black">
                                    {previewTemplate.name}
                                </h3>
                                {previewTemplate.description && <p className="mt-1 text-sm text-neutral-700">{previewTemplate.description}</p>}
                            </div>
                            <button
                                type="button"
                                onClick={() => setPreviewTemplate(null)}
                                aria-label="Close template preview"
                                className="w-9 h-9 rounded-xl border-2 border-black bg-[#FAF6EE] hover:bg-neutral-200 flex items-center justify-center font-black"
                            >
                                <X className="w-5 h-5 text-black" />
                            </button>
                        </div>

                        {/* Recipient Switcher Bar */}
                        <div className="p-3 bg-[#FAF6EE] rounded-xl border-2 border-black flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                            <span className="font-black text-black flex items-center gap-1.5">
                                <Sparkles className="w-4 h-4 text-amber-600" />
                                Test Real Recipient Data:
                            </span>
                            <div className="flex items-center gap-2">
                                {SAMPLE_RECIPIENTS.map((rec, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => setSampleRecipientIndex(idx)}
                                        className={`px-2.5 py-1 rounded-lg border-2 border-black font-black text-xs transition-all ${
                                            sampleRecipientIndex === idx
                                                ? "bg-[#FFE566] shadow-[2px_2px_0px_#000]"
                                                : "bg-white hover:bg-neutral-100"
                                        }`}
                                    >
                                        {rec.name.split(" ")[0]}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Large Full Resolution Certificate Preview */}
                        <div className="w-full rounded-2xl border-3 border-black bg-neutral-900/5 p-4 flex items-center justify-center shadow-inner overflow-hidden">
                            <div className="w-full rounded-xl overflow-hidden border-2 border-black shadow-lg">
                                <CertificateThumbnailPreview
                                    design={previewTemplate.design}
                                    sampleRecipientName={SAMPLE_RECIPIENTS[sampleRecipientIndex].name}
                                    sampleCollege={SAMPLE_RECIPIENTS[sampleRecipientIndex].college}
                                    sampleEventTitle={SAMPLE_RECIPIENTS[sampleRecipientIndex].event}
                                />
                            </div>
                        </div>

                        {/* Template Details & Metadata Info (All 10 Phase 8 Attributes) */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                            <div className="p-3 rounded-xl border-2 border-black bg-[#FAF6EE]">
                                <span className="text-[10px] font-bold text-neutral-500 uppercase block">Category</span>
                                <span className="font-black text-black capitalize">{previewTemplate.category}</span>
                                <span className="mt-1 block capitalize text-neutral-700">{(previewTemplate.style || previewTemplate.design.style || "classic").replace(/_/g, " ")}</span>
                            </div>
                            <div className="p-3 rounded-xl border-2 border-black bg-[#FAF6EE]">
                                <span className="text-[10px] font-bold text-neutral-500 uppercase block">Page Size</span>
                                <span className="font-black text-black">{previewTemplate.pageSizeLabel || `${previewTemplate.pageWidth} × ${previewTemplate.pageHeight} pt`}</span>
                            </div>
                            <div className="p-3 rounded-xl border-2 border-black bg-[#FAF6EE]">
                                <span className="text-[10px] font-bold text-neutral-500 uppercase block">Orientation</span>
                                <span className="font-black text-black capitalize">{previewTemplate.orientation}</span>
                            </div>
                            <div className="p-3 rounded-xl border-2 border-black bg-[#FAF6EE]">
                                <span className="text-[10px] font-bold text-neutral-500 uppercase block">Owner Club</span>
                                <span className="font-black text-black truncate block">{previewTemplate.ownerClubName || (previewTemplate.isSystem ? "Orbix Official" : "Your Club")}</span>
                            </div>
                            <div className="p-3 rounded-xl border-2 border-black bg-[#FAF6EE]">
                                <span className="text-[10px] font-bold text-neutral-500 uppercase block">Version / Status</span>
                                <span className="font-black text-black">v{previewTemplate.version} · {previewTemplate.status}</span>
                            </div>
                            <div className="p-3 rounded-xl border-2 border-black bg-[#FAF6EE]">
                                <span className="text-[10px] font-bold text-neutral-500 uppercase block">Total Issued</span>
                                <span className="font-black text-emerald-700 flex items-center gap-1">
                                    <Award className="w-3.5 h-3.5" /> {previewTemplate.usageCount || 0}
                                </span>
                            </div>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t-2 border-black/10">
                            <button
                                type="button"
                                onClick={() => setPreviewTemplate(null)}
                                className="px-4 py-2.5 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-xs font-bold"
                            >
                                Close Preview
                            </button>

                            <div className="flex flex-wrap items-center gap-2">
                                {previewTemplate.isSystem ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const tmpl = previewTemplate;
                                            setPreviewTemplate(null);
                                            handleUseSystemTemplate(tmpl);
                                        }}
                                        className="px-6 py-2.5 rounded-xl border-2 border-black bg-[#a2ff86] hover:bg-[#8ee673] text-xs sm:text-sm font-black shadow-[3px_3px_0px_#000] flex items-center gap-2 transition-transform active:translate-x-0.5 active:translate-y-0.5"
                                    >
                                        <span>Use template</span>
                                        <ArrowRight className="w-4 h-4" />
                                    </button>
                                ) : (
                                    <>
                                        <button type="button" onClick={() => {
                                            handleStartRename(previewTemplate);
                                            setPreviewTemplate(null);
                                        }} className="rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-bold hover:bg-neutral-100">
                                            Rename
                                        </button>
                                        <button type="button" onClick={() => {
                                            handleArchiveClubTemplate(previewTemplate);
                                            setPreviewTemplate(null);
                                        }} className="rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50">
                                            Archive
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const tmpl = previewTemplate;
                                                setPreviewTemplate(null);
                                                handleDuplicateClubTemplate(tmpl.id);
                                            }}
                                            className="px-4 py-2.5 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-xs font-bold shadow-[2px_2px_0px_#000] flex items-center gap-1.5"
                                        >
                                            <Copy className="w-3.5 h-3.5" />
                                            <span>Duplicate</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                const tmpl = previewTemplate;
                                                setPreviewTemplate(null);
                                                onSelectTemplate(tmpl.design, tmpl.name, tmpl.id);
                                            }}
                                            className="px-4 py-2.5 rounded-xl border-2 border-black bg-[#FFE566] hover:bg-[#ebd04e] text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5"
                                        >
                                            <Edit3 className="w-3.5 h-3.5" />
                                            <span>Edit Design</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                const tmpl = previewTemplate;
                                                setPreviewTemplate(null);
                                                if (onIssueWithTemplate) {
                                                    onIssueWithTemplate(tmpl.design, tmpl.name, tmpl.id);
                                                } else {
                                                    onSelectTemplate(tmpl.design, tmpl.name, tmpl.id);
                                                }
                                            }}
                                            className="px-5 py-2.5 rounded-xl border-2 border-black bg-[#a2ff86] hover:bg-[#8ee673] text-xs sm:text-sm font-black shadow-[3px_3px_0px_#000] flex items-center gap-1.5 transition-transform active:translate-x-0.5 active:translate-y-0.5"
                                        >
                                            <Sparkles className="w-4 h-4" />
                                            <span>Issue Certificates</span>
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </dialog>
            )}

            {/* Archive Template Confirmation Modal */}
            <ConfirmationModal
                isOpen={Boolean(templateToArchive)}
                onClose={() => setTemplateToArchive(null)}
                onConfirm={handleConfirmArchive}
                title="Archive Certificate Template"
                description={`Are you sure you want to archive "${templateToArchive?.name || "this template"}"? It will no longer appear in your active template library.`}
                confirmText="Archive Template"
                confirmLabel="Archive"
                variant="danger"
                isLoading={isArchiving}
            />
        </div>
    );
};
