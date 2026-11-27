"""Never cache API responses, including per-account data and errors."""
class APINoStoreMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path == "/api" or request.path.startswith("/api/"):
            response["Cache-Control"] = "no-store"
            response["CDN-Cache-Control"] = "no-store"
            response["Vercel-CDN-Cache-Control"] = "no-store"
        return response
