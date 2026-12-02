package pl.uiwms.administration;

import java.util.Locale;

public final class EmployeeValidation {
    private EmployeeValidation() {}
    public static final String NAME = "\\p{L}[\\p{L}\\p{M}]*(?:[ '\u2019-]\\p{L}[\\p{L}\\p{M}]*)*";
    public static String name(String value) { return value == null ? null : value.strip().replaceAll("\\s+", " "); }
    public static String email(String value) { return value == null || value.isBlank() ? null : value.strip().toLowerCase(Locale.ROOT); }
}
