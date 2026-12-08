/**
 * INTERVIEWBIT VERIFICATION ADAPTER
 * Official REST API profile inspector for InterviewBit accounts.
 */

import type { PlatformAdapter, AdapterFetchResult, VerificationInstructions } from "./adapterInterface.js";
import { extractChallengeCandidates } from "../challengeCryptoService.js";

export class InterviewBitAdapter implements PlatformAdapter {
    public readonly portal = 'interviewbit';
    public readonly displayName = 'InterviewBit';
    public readonly defaultTargetField = 'bio';
    public readonly supportedTargetFields = ['bio'] as const;
    public readonly supportsChallengeVerification = true;
    public readonly supportsOAuthVerification = false;

    public async fetchProfile(handle: string): Promise<AdapterFetchResult> {
        const cleanHandle = handle.trim().replace(/^@+/, "");
        if (!cleanHandle || !/^[a-zA-Z0-9_\-\.]{1,50}$/.test(cleanHandle)) {
            return {
                success: false,
                portal: this.portal,
                handle,
                targetFieldsContent: {},
                errorCode: 'NOT_FOUND',
                errorMessage: 'Empty or invalid InterviewBit handle',
            };
        }

        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 8000);

            const profileUrl = `https://www.interviewbit.com/profile/${encodeURIComponent(cleanHandle)}/`;
            const encodedId = encodeURIComponent(cleanHandle).replace(/\./g, '%2E');

            const res = await fetch(`https://www.interviewbit.com/v2/profile/username?id=${encodedId}`, {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                    "Accept": "application/json, text/plain, */*",
                    "Referer": "https://www.interviewbit.com/",
                },
                signal: controller.signal,
            });

            clearTimeout(timeoutId);

            if (res.redirected && res.url && /(?:login|sign[-_]?in|auth|accounts\.scaler)/i.test(res.url)) {
                return {
                    success: false,
                    portal: this.portal,
                    handle: cleanHandle,
                    targetFieldsContent: {},
                    errorCode: 'NETWORK_ERROR',
                    errorMessage: 'InterviewBit redirected the profile verification request to a login page.',
                };
            }

            if (res.status === 404) {
                return {
                    success: false,
                    portal: this.portal,
                    handle: cleanHandle,
                    targetFieldsContent: {},
                    errorCode: 'NOT_FOUND',
                    errorMessage: `InterviewBit user '${cleanHandle}' does not exist.`,
                };
            }

            if (res.status === 403) {
                const bodyText = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
                const lowBody = bodyText.toLowerCase();
                if (
                    lowBody.includes('captcha') ||
                    lowBody.includes('cloudflare') ||
                    lowBody.includes('request could not be satisfied') ||
                    lowBody.includes('access denied') ||
                    lowBody.includes('just a moment') ||
                    lowBody.includes('security check')
                ) {
                    return {
                        success: false,
                        portal: this.portal,
                        handle: cleanHandle,
                        targetFieldsContent: {},
                        errorCode: 'RATE_LIMITED',
                        errorMessage: 'InterviewBit temporarily blocked automated verification requests. Please retry shortly.',
                    };
                }
                return {
                    success: false,
                    portal: this.portal,
                    handle: cleanHandle,
                    targetFieldsContent: {},
                    errorCode: 'NOT_FOUND',
                    errorMessage: `Unable to access InterviewBit profile '${cleanHandle}' (HTTP 403): the profile may be Private or inaccessible. Ensure your handle is correct and your profile is set to Public under Privacy Settings.`,
                };
            }

            if (res.status === 429) {
                return {
                    success: false,
                    portal: this.portal,
                    handle: cleanHandle,
                    targetFieldsContent: {},
                    errorCode: 'RATE_LIMITED',
                    errorMessage: 'InterviewBit API rate limit exceeded. Please retry in a few moments.',
                };
            }

            if (!res.ok) {
                return {
                    success: false,
                    portal: this.portal,
                    handle: cleanHandle,
                    targetFieldsContent: {},
                    errorCode: 'NETWORK_ERROR',
                    errorMessage: `InterviewBit API responded with HTTP ${res.status}`,
                };
            }

            const contentType = typeof res.headers?.get === 'function'
                ? (res.headers.get('content-type') || '').toLowerCase()
                : '';
            let data: any;
            if (typeof res.text === 'function') {
                const rawText = await res.text();
                const trimmed = rawText.trim();
                if (
                    contentType.includes('text/html') ||
                    trimmed.startsWith('<!DOCTYPE') ||
                    trimmed.startsWith('<html')
                ) {
                    return {
                        success: false,
                        portal: this.portal,
                        handle: cleanHandle,
                        targetFieldsContent: {},
                        errorCode: 'INVALID_RESPONSE',
                        errorMessage: 'InterviewBit returned HTML instead of JSON during profile verification.',
                    };
                }
                try {
                    data = trimmed ? JSON.parse(trimmed) : null;
                } catch {
                    return {
                        success: false,
                        portal: this.portal,
                        handle: cleanHandle,
                        targetFieldsContent: {},
                        errorCode: 'INVALID_RESPONSE',
                        errorMessage: 'Failed to parse JSON response from InterviewBit during profile verification.',
                    };
                }
            } else {
                try {
                    data = (await res.json()) as any;
                } catch {
                    return {
                        success: false,
                        portal: this.portal,
                        handle: cleanHandle,
                        targetFieldsContent: {},
                        errorCode: 'INVALID_RESPONSE',
                        errorMessage: 'Failed to parse JSON response from InterviewBit during profile verification.',
                    };
                }
            }

            if (!data || typeof data !== 'object' || (!data.username && !data.id && !data.name)) {
                return {
                    success: false,
                    portal: this.portal,
                    handle: cleanHandle,
                    targetFieldsContent: {},
                    errorCode: 'NOT_FOUND',
                    errorMessage: `InterviewBit user '${cleanHandle}' not found.`,
                };
            }

            const bio = typeof data.bio === 'string' && data.bio.trim()
                ? data.bio.trim()
                : null;

            const targetFieldsContent: Record<string, string | null | undefined> = {
                bio,
            };

            return {
                success: true,
                portal: this.portal,
                handle: cleanHandle,
                targetFieldsContent,
                rawProfile: data,
            };
        } catch (err: any) {
            const isTimeout = err?.name === 'AbortError' || err?.code === 'ABORT_ERR';
            return {
                success: false,
                portal: this.portal,
                handle: cleanHandle,
                targetFieldsContent: {},
                errorCode: isTimeout ? 'RATE_LIMITED' : 'NETWORK_ERROR',
                errorMessage: isTimeout
                    ? 'InterviewBit API request timed out'
                    : (err?.message || 'Failed to connect to InterviewBit API'),
            };
        }
    }

    public extractCandidates(fetchResult: AdapterFetchResult, targetField?: string): string[] {
        if (!fetchResult.success || !fetchResult.targetFieldsContent) {
            return [];
        }

        const candidates: string[] = [];
        const fieldsToInspect = targetField
            ? [targetField]
            : this.supportedTargetFields;

        for (const field of fieldsToInspect) {
            const content = fetchResult.targetFieldsContent[field];
            if (content) {
                candidates.push(...extractChallengeCandidates(content));
            }
        }

        return Array.from(new Set(candidates));
    }

    public getInstructions(token: string, targetField: string = this.defaultTargetField, handle?: string): VerificationInstructions {
        const profileSettingsUrl = 'https://www.interviewbit.com/profile/settings/';
        const fieldName = this.supportedTargetFields.includes(targetField as any) ? targetField : this.defaultTargetField;
        return {
            fieldName,
            displayFieldName: 'Bio',
            instructions: `Open your InterviewBit Settings (${profileSettingsUrl}), locate the Bio field under Profile, enter or append '${token}', click Save, ensure your profile is set to Public under Privacy Settings, and return to Orbix to click Verify.`,
            profileSettingsUrl,
        };
    }
}
