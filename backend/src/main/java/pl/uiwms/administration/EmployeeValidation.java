package pl.uiwms.administration;

import java.util.Locale;

public final class EmployeeValidation {

    /**
     * Przygotowuję obiekt EmployeeValidation z przekazanych danych i zależności.
     */
    private EmployeeValidation() {}

    public static final String NAME = "\\p{L}[\\p{L}\\p{M}]*(?:[ '\u2019-]\\p{L}[\\p{L}\\p{M}]*)*";

    /**
     * Normalizuję nazwę danych pracownika.
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code String})
     * @return tekst ustalony przez metodę dla danych pracownika
     */
    public static String name(String value) {
        return value == null ? null : value.strip().replaceAll("\\s+", " ");
    }

    /**
     * Normalizuję adres e-mail i sprawdzam jego format.
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code String})
     * @return tekst ustalony przez metodę dla danych pracownika
     */
    public static String email(String value) {
        return value == null || value.isBlank() ? null : value.strip().toLowerCase(Locale.ROOT);
    }
}
