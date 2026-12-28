package pl.uiwms;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class WarehouseApplication {

    /**
     * Uruchamiam aplikację Spring Boot z podanymi argumentami.
     * @param args argumenty wywołania ({@code String[]})
     * Nie zwracam wartości.
     */
    public static void main(String[] args) {
        SpringApplication.run(WarehouseApplication.class, args);
    }
}
