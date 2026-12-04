FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/nginx.conf
COPY site/ /usr/share/nginx/html/

# Experimento (docs/relatorio.md, seção 6): GZIP_STATIC=1 pré-comprime HTML/JS/CSS
# no build e liga o gzip_static, para o nginx não comprimir a cada requisição.
ARG GZIP_STATIC=0
RUN if [ "$GZIP_STATIC" = "1" ]; then \
      find /usr/share/nginx/html -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' \) -exec gzip -k -6 {} \; && \
      sed -i 's/gzip            on;/gzip            on;\n  gzip_static     on;/' /etc/nginx/nginx.conf; \
    fi
