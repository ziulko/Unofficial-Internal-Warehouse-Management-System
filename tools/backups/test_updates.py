import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
import updates

SHA = "a" * 40
OTHER = "b" * 40


class UpdateDiscoveryTests(unittest.TestCase):
    def local(self, revision=SHA, dirty="false"):
        """Przygotowuję kontrolowane metadane lokalnych komponentów do scenariusza testowego.

        Args:
            revision: identyfikator wersji lub rewizji.
            dirty: informacja o niezatwierdzonych zmianach.

        Returns:
            słownik wersji używany w teście.
        """
        return {
            part: {"version": "0.1.0", "revision": revision, "sourceDirty": dirty}
            for part in ("backend", "frontend")
        }

    def test_exact_commit_comparison_for_both_components(self):
        """Sprawdzam porównanie dokładnych commitów obu komponentów.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        self.assertEqual(updates.compare(self.local(), SHA), "same")
        self.assertEqual(updates.compare(self.local(), OTHER), "different")

    def test_dirty_unknown_and_mixed_builds_are_never_current(self):
        """Sprawdzam rozróżnianie lokalnych zmian, nieznanych i mieszanych wersji.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        self.assertEqual(updates.compare(self.local(dirty="true"), SHA), "local_changes")
        self.assertEqual(updates.compare(self.local(revision="unknown"), SHA), "unknown")
        self.assertEqual(updates.compare(self.local(dirty="unknown"), SHA), "unknown")
        local = self.local()
        local["frontend"]["revision"] = OTHER
        self.assertEqual(updates.compare(local, SHA), "mixed_versions")

    def test_disabled_integration_makes_no_network_request(self):
        """Sprawdzam brak żądań sieciowych przy wyłączonej integracji.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """

        def unexpected(*args, **kwargs):
            """Przerywam test, gdy nastąpi nieoczekiwane wywołanie integracji.

            Args:
                *args: pozycyjne argumenty wywołania.
                **kwargs: nazwane opcje wywołania.

            Returns:
                brak wyniku; zgłaszam AssertionError.
            """
            raise AssertionError("Network must remain disabled")

        result = updates.discover(updates.DEFAULTS, self.local(), fetch=unexpected)
        self.assertEqual(result["status"], "not_configured")
        self.assertFalse(result["installationAvailable"])
        self.assertEqual(result["branchComparison"], "unknown")

    def test_private_repository_failure_is_not_reported_as_current(self):
        """Sprawdzam odróżnianie błędu dostępu do repozytorium od zgodnej wersji.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """

        def unavailable(*args, **kwargs):
            """Symuluję niedostępność zdalnego źródła w teście aktualizacji.

            Args:
                *args: pozycyjne argumenty wywołania.
                **kwargs: nazwane opcje wywołania.

            Returns:
                brak wyniku; zgłaszam błąd przewidziany przez scenariusz.
            """
            raise updates.DiscoveryError("repository_unavailable")

        result = updates.discover(
            {**updates.DEFAULTS, "enabled": True}, self.local(), fetch=unavailable
        )
        self.assertEqual(result["status"], "repository_unavailable")
        self.assertEqual(result["branchComparison"], "unknown")

    def test_release_tag_is_resolved_instead_of_target_branch(self):
        """Sprawdzam ustalenie commita tagu wydania zamiast użycia nazwy gałęzi.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """

        def fetch(repo, endpoint, token, optional=False):
            """Zwracam kontrolowaną odpowiedź API dla scenariusza testowego.

            Args:
                repo: repozytorium w formacie właściciel/nazwa.
                endpoint: ścieżka endpointu API.
                token: token wymagany przez wywoływany mechanizm.
                optional: flaga dopuszczająca brak zasobu.

            Returns:
                dane testowe właściwe dla wskazanego endpointu.
            """
            if endpoint == "/commits/main":
                return {"sha": OTHER}
            if endpoint == "/releases/latest":
                return {"tag_name": "v0.1.0", "target_commitish": "main", "body": "Notes"}
            if endpoint == "/commits/v0.1.0":
                return {"sha": SHA}
            raise AssertionError(endpoint)

        result = updates.discover({**updates.DEFAULTS, "enabled": True}, self.local(), fetch=fetch)
        self.assertEqual(result["branchComparison"], "different")
        self.assertEqual(result["releaseComparison"], "same")
        self.assertFalse(result["installationAvailable"])

    def test_missing_release_still_preserves_branch_comparison(self):
        """Sprawdzam zachowanie porównania gałęzi przy braku wydania.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """

        def fetch(repo, endpoint, token, optional=False):
            """Zwracam kontrolowaną odpowiedź API dla scenariusza testowego.

            Args:
                repo: repozytorium w formacie właściciel/nazwa.
                endpoint: ścieżka endpointu API.
                token: token wymagany przez wywoływany mechanizm.
                optional: flaga dopuszczająca brak zasobu.

            Returns:
                dane testowe właściwe dla wskazanego endpointu.
            """
            return None if optional else {"sha": SHA}

        result = updates.discover({**updates.DEFAULTS, "enabled": True}, self.local(), fetch=fetch)
        self.assertEqual(result["status"], "no_release")
        self.assertEqual(result["branchComparison"], "same")
        self.assertEqual(result["releaseComparison"], "unknown")

    def test_credentials_are_only_sent_in_headers_and_are_not_returned(self):
        """Sprawdzam przekazywanie poświadczeń wyłącznie w nagłówkach i pomijanie ich w wyniku.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """

        class Reply:
            def __enter__(self):
                """Udostępniam obiekt odpowiedzi testowej na czas bloku with.

                Nie przyjmuję argumentów.

                Returns:
                    bieżący obiekt odpowiedzi.
                """
                return self

            def __exit__(self, *args):
                """Kończę blok with korzystający z testowej odpowiedzi.

                Args:
                    *args: pozycyjne argumenty wywołania.

                Returns:
                    brak wartości.
                """
                pass

            def read(self, *args):
                """Zwracam bajty kontrolowanej odpowiedzi HTTP używanej w teście aktualizacji.

                Args:
                    *args: pozycyjne argumenty wywołania.

                Returns:
                    odczytany dokument albo wartość domyślna.
                """
                return ('{"sha":"' + SHA + '"}').encode()

        with patch.object(urllib.request, "build_opener") as builder:
            builder.return_value.open.return_value = Reply()
            result = updates.github_json(updates.REPOSITORY, "/commits/main", "PRIVATE_TEST_TOKEN")
            request = builder.return_value.open.call_args.args[0]
            self.assertEqual(request.headers["Authorization"], "Bearer PRIVATE_TEST_TOKEN")
            self.assertNotIn("PRIVATE_TEST_TOKEN", request.full_url)
            self.assertNotIn("PRIVATE_TEST_TOKEN", str(result))

    def test_redirects_cannot_leak_credentials(self):
        """Sprawdzam blokowanie przekierowań mogących ujawnić poświadczenia.

        Nie przyjmuję argumentów.

        Returns:
            brak wartości; nieudana asercja kończy test błędem.
        """
        handler = updates.NoRedirect()
        self.assertIsNone(handler.redirect_request(None, None, 302, "", {}, "https://example.org"))


if __name__ == "__main__":
    unittest.main()
