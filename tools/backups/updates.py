"""Read-only update discovery scaffold. Installation is deliberately unavailable."""

import datetime as dt
import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request
import backup

REPOSITORY = "ziulko/Unofficial-Internal-Warehouse-Management-System"
DEFAULTS = {"enabled": False, "repository": REPOSITORY, "branch": "main"}
SHA = re.compile(r"^[a-f0-9]{40}$")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        """Blokuję przekierowanie HTTP, aby token prywatnego repozytorium nie trafił do innego adresata.

        Args:
            req: żądanie HTTP przed przekierowaniem.
            fp: strumień odpowiedzi HTTP.
            code: kod elementu lub wynik operacji.
            msg: opis statusu HTTP.
            headers: nagłówki HTTP.
            newurl: adres proponowanego przekierowania.

        Returns:
            None, czyli odmowa automatycznego przekierowania.
        """
        return None  # Never forward a private-repository credential to another origin.


class DiscoveryError(Exception):
    def __init__(self, code):
        """Przygotowuję stan obiektu z przekazanych argumentów.

        Args:
            code: kod elementu lub wynik operacji.

        Returns:
            brak wartości; przygotowuję obiekt.
        """
        self.code = code
        super().__init__(code)


def github_json(repository, endpoint, token="", optional=False):
    """Odczytuję JSON ze stałego API GitHub, przekazując token wyłącznie w nagłówku i blokując przekierowania do innych adresów.

    Args:
        repository: repozytorium w formacie właściciel/nazwa.
        endpoint: ścieżka endpointu API.
        token: token wymagany przez wywoływany mechanizm.
        optional: flaga dopuszczająca brak zasobu.

    Returns:
        dokument JSON, opcjonalnie None dla dopuszczonego 404; pozostałe błędy zamieniam na DiscoveryError.
    """
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise DiscoveryError("invalid_configuration")
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "UIWMS-update-scaffold",
        "X-GitHub-Api-Version": "2026-03-10",
    }
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(
        "https://api.github.com/repos/" + repository + endpoint, headers=headers
    )
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=8) as response:
            data = response.read(2 * 1024 * 1024 + 1)
            if len(data) > 2 * 1024 * 1024:
                raise DiscoveryError("invalid_response")
            return json.loads(data)
    except urllib.error.HTTPError as error:
        if error.code == 404 and optional:
            return None
        raise DiscoveryError(
            {
                401: "authentication_required",
                403: "access_or_rate_limit",
                404: "repository_unavailable",
                429: "access_or_rate_limit",
            }.get(error.code, "github_unavailable")
        ) from None
    except (OSError, ValueError):
        raise DiscoveryError("github_unavailable") from None


def image_metadata(container):
    """Odczytuję etykiety obrazu faktycznie przypisanego do wskazanego kontenera.

    Args:
        container: nazwa kontenera SQL.

    Returns:
        wersja, commit, stan lokalnych zmian i identyfikator obrazu.
    """
    try:
        state = backup.inspect(container)
        labels = backup.inspect(state["Image"])["Config"].get("Labels") or {}
        return {
            "version": labels.get("org.opencontainers.image.version", "0.1.0"),
            "revision": labels.get("org.opencontainers.image.revision", "unknown"),
            "sourceDirty": labels.get("pl.uiwms.source-dirty", "unknown"),
            "imageId": state["Image"],
        }
    except Exception:
        return {
            "version": "unknown",
            "revision": "unknown",
            "sourceDirty": "unknown",
            "imageId": "",
        }


def local_version():
    """Odczytuję metadane aktualnych obrazów backendu i frontendu.

    Nie przyjmuję argumentów.

    Returns:
        słownik obu komponentów wdrożenia.
    """
    return {
        "backend": image_metadata(os.environ.get("BACKUP_BACKEND", "uiwms-backend-1")),
        "frontend": image_metadata(os.environ.get("UPDATE_FRONTEND", "uiwms-frontend-1")),
    }


def compare(local, remote_sha):
    """Porównuję commity komponentów i stan zmian lokalnych ze wskazanym commitem zdalnym.

    Args:
        local: metadane lokalnego wdrożenia.
        remote_sha: commit odczytany ze zdalnego repozytorium.

    Returns:
        same, different, unknown, mixed_versions albo local_changes.
    """
    parts = [local.get("backend", {}), local.get("frontend", {})]
    # A Git SHA alone cannot identify uncommitted source code baked into an image.
    if any(str(part.get("sourceDirty")).lower() == "true" for part in parts):
        return "local_changes"
    if not SHA.fullmatch(str(remote_sha)) or any(
        not SHA.fullmatch(str(p.get("revision"))) or str(p.get("sourceDirty")).lower() != "false"
        for p in parts
    ):
        return "unknown"
    if parts[0]["revision"] != parts[1]["revision"]:
        return "mixed_versions"
    return "same" if parts[0]["revision"] == remote_sha else "different"


def discover(settings, local, token="", fetch=github_json):
    """Sprawdzam konfigurację integracji i porównuję lokalne obrazy z gałęzią oraz wydaniem GitHub, rozwiązując tag do rzeczywistego commita.

    Args:
        settings: ustawienia mechanizmu.
        local: metadane lokalnego wdrożenia.
        token: token wymagany przez wywoływany mechanizm.
        fetch: funkcja odczytująca zdalne dane.

    Returns:
        stan sprawdzenia i porównania wersji; integracja nie instaluje aktualizacji.
    """
    result = {
        "mode": "scaffold",
        "installationAvailable": False,
        "local": local,
        "repository": settings.get("repository", REPOSITORY),
        "branch": settings.get("branch", "main"),
        "checkedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "branchComparison": "unknown",
        "releaseComparison": "unknown",
        "release": None,
    }
    if not settings.get("enabled", False):
        return {**result, "status": "not_configured"}
    try:
        head = fetch(
            result["repository"], "/commits/" + urllib.parse.quote(result["branch"], safe=""), token
        )
        remote_sha = head.get("sha", "")
        if not SHA.fullmatch(remote_sha):
            raise DiscoveryError("invalid_response")
        result.update(branchSha=remote_sha, branchComparison=compare(local, remote_sha))
        release = fetch(result["repository"], "/releases/latest", token, optional=True)
        if release:
            if release.get("draft") or release.get("prerelease"):
                raise DiscoveryError("invalid_response")
            tag = release.get("tag_name", "")
            if not isinstance(tag, str) or not tag or len(tag) > 128:
                raise DiscoveryError("invalid_response")
            # target_commitish can be "main". Resolve the tag to its actual commit.
            commit = fetch(
                result["repository"], "/commits/" + urllib.parse.quote(tag, safe=""), token
            )
            if not SHA.fullmatch(commit.get("sha", "")):
                raise DiscoveryError("invalid_response")
            result["release"] = {
                "tag": tag,
                "revision": commit["sha"],
                "publishedAt": release.get("published_at"),
                "notes": str(release.get("body") or "")[:4000],
            }
            result["releaseComparison"] = compare(local, commit["sha"])
        return {**result, "status": "checked" if release else "no_release"}
    except DiscoveryError as error:
        # Lack of access must never turn into "your installation is current".
        return {**result, "status": error.code}


def tick(control, read, write):
    """Odbieram zlecenie sprawdzenia wersji, odczytuję opcjonalny token z prywatnego pliku i zapisuję wynik porównania; nie instaluję aktualizacji.

    Args:
        control: katalog sterujący agenta.
        read: funkcja odczytująca stan.
        write: funkcja zapisująca dokument JSON w katalogu sterującym.

    Returns:
        brak wartości; wykonuję potrzebne operacje i zapisuję ich stan.
    """
    settings = read("updates-settings.json", DEFAULTS)
    request = Path(control) / "update-check.request.json"
    if not request.exists():
        return
    # Claim the request before network I/O; no backup/restore or container changes here.
    request.unlink()
    try:
        token_path = Path(
            os.environ.get("GITHUB_TOKEN_FILE", "/run/uiwms-update-secrets/github-token")
        )
        token = token_path.read_text("utf-8").strip() if token_path.is_file() else ""
        write("updates.json", discover(settings, local_version(), token))
    except Exception:
        write(
            "updates.json",
            {
                "mode": "scaffold",
                "installationAvailable": False,
                "status": "check_failed",
                "branchComparison": "unknown",
                "releaseComparison": "unknown",
                "local": local_version(),
            },
        )


def initialize(read, write):
    """Uzupełniam ustawienia sprawdzania aktualizacji i odświeżam tożsamość lokalnych obrazów, resetując wynik porównania z repozytorium.

    Args:
        read: funkcja odczytująca stan.
        write: funkcja zapisująca dokument JSON w katalogu sterującym.

    Returns:
        brak wartości; inicjalizuję stan na dysku.
    """
    if not read("updates-settings.json"):
        write("updates-settings.json", DEFAULTS)
    # Refresh the local identity after a rebuild, even while remote discovery is disabled.
    state = read("updates.json")
    write(
        "updates.json",
        {
            **state,
            "mode": "scaffold",
            "installationAvailable": False,
            "status": "not_configured"
            if not read("updates-settings.json").get("enabled")
            else "not_checked",
            "repository": read("updates-settings.json").get("repository", REPOSITORY),
            "branch": read("updates-settings.json").get("branch", "main"),
            "branchComparison": "unknown",
            "releaseComparison": "unknown",
            "local": local_version(),
        },
    )
