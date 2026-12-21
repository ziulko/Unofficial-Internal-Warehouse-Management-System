FROM maven:3.10.2-eclipse-temurin-27 AS build
WORKDIR /app
COPY pom.xml .
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -B -q package

FROM eclipse-temurin:25-jre AS runtime-base
ARG APP_REVISION=unknown
ARG APP_SOURCE_DIRTY=unknown
LABEL org.opencontainers.image.version="0.1.0" org.opencontainers.image.revision=$APP_REVISION pl.uiwms.source-dirty=$APP_SOURCE_DIRTY
ENV APP_BUILD_REVISION=$APP_REVISION APP_BUILD_DIRTY=$APP_SOURCE_DIRTY
WORKDIR /app
RUN mkdir -p /app/uploads/chat && chown -R 10001:10001 /app/uploads
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]

FROM runtime-base AS ci-runtime
COPY backend-0.1.0-SNAPSHOT.jar app.jar

FROM runtime-base AS runtime
COPY --from=build /app/target/backend-0.1.0-SNAPSHOT.jar app.jar
