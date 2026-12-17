FROM mcr.microsoft.com/dotnet/sdk:10.0 AS publish

WORKDIR /src

COPY client/PocketBaseSse.Client.csproj client/
RUN dotnet restore client/PocketBaseSse.Client.csproj

COPY client/ client/
RUN dotnet publish client/PocketBaseSse.Client.csproj \
    --configuration Release \
    --output /app/publish \
    --no-restore \
    -p:AssemblePocketBaseDistribution=false

FROM alpine:3.22 AS pocketbase

ARG POCKETBASE_VERSION=0.43.1
ARG TARGETARCH
ARG TARGETVARIANT

RUN apk add --no-cache ca-certificates unzip wget \
    && case "${TARGETARCH}/${TARGETVARIANT}" in \
         amd64/) platform=linux_amd64 ;; \
         arm64/) platform=linux_arm64 ;; \
         arm/v7) platform=linux_armv7 ;; \
         ppc64le/) platform=linux_ppc64le ;; \
         s390x/) platform=linux_s390x ;; \
         *) echo "Unsupported architecture: ${TARGETARCH}/${TARGETVARIANT}" >&2; exit 1 ;; \
       esac \
    && wget -qO /tmp/pocketbase.zip \
         "https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v${POCKETBASE_VERSION}/pocketbase_${POCKETBASE_VERSION}_${platform}.zip" \
    && unzip -p /tmp/pocketbase.zip pocketbase > /tmp/pocketbase \
    && chmod +x /tmp/pocketbase \
    && rm /tmp/pocketbase.zip

FROM alpine:3.22

ENV TZ=America/Sao_Paulo

RUN apk add --no-cache ca-certificates tzdata \
    && addgroup -S pocketbase \
    && adduser -S -D -H -G pocketbase pocketbase \
    && mkdir -p /pb/pb_data /pb/pb_migrations /pb/pb_public \
    && chown -R pocketbase:pocketbase /pb

WORKDIR /pb

COPY --from=pocketbase --chown=pocketbase:pocketbase /tmp/pocketbase /pb/pocketbase
COPY --from=publish --chown=pocketbase:pocketbase /app/publish/wwwroot/ /pb/pb_public/
COPY --chown=pocketbase:pocketbase pocketbase/pb_migrations/ /pb/pb_migrations/

VOLUME ["/pb/pb_data"]
EXPOSE 8090

USER pocketbase

ENTRYPOINT ["/pb/pocketbase"]
CMD ["--dir=/pb/pb_data", "--publicDir=/pb/pb_public", "--migrationsDir=/pb/pb_migrations", "serve", "--http=0.0.0.0:8090"]
