import { hasPublicPageData } from "../../../shared/seo/bootstrap";
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { metadataFor, headHtml } from '../../../shared/seo/metadata';
import { routePolicy } from '../../../shared/seo/routes';
import { initPublicWebVitalsObserver, recordPublicRouteTelemetry } from '../telemetry/publicRumClient';
import { initialSeoData, initialSeoStatus, publicSite, loadPublicData, discardOtherBootstrap, beginPublicNavigation } from './client';
export function RouteSeo() {
    const { pathname, search, key } = useLocation();
    const navigate = useNavigate();
    useEffect(() => initPublicWebVitalsObserver(), []);
    useEffect(() => {
        const controller = new AbortController();
        const policy = routePolicy(pathname);
        beginPublicNavigation(key);
        discardOtherBootstrap(pathname);
        if (policy.redirect) { navigate(policy.redirect, { replace: true }); return () => controller.abort(); }
        const update = (data = initialSeoData(pathname), status = initialSeoStatus(pathname) ?? policy.status) => {
            const meta = metadataFor(pathname, publicSite, data, status);
            document.head.querySelectorAll('[data-orbix-seo]').forEach(node => node.remove());
            const template = document.createElement('template'); template.innerHTML = headHtml(meta);
            document.head.append(template.content);
        };
        update();
        recordPublicRouteTelemetry(pathname, search);
        const page = Number(new URLSearchParams(search).get('page')) || 1;
        if (hasPublicPageData(initialSeoData(pathname),pathname,page)) return () => controller.abort();
        if (['club', 'event', 'events', 'clubs', 'educator'].includes(policy.kind)) {
            loadPublicData(pathname, Number(new URLSearchParams(search).get('page')) || 1, key)
                .then(payload => { if (!controller.signal.aborted) update(payload.data, payload.status); })
                .catch(() => { if (!controller.signal.aborted) update(undefined, 503); });
        }
        return () => controller.abort();
    }, [pathname, search, key, navigate]);
    return null;
}
