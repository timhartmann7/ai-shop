import catalogJson from "../../data/catalog.json";
import { Catalog } from "./catalog";
import { JsonCatalogRepository } from "./json-catalog-repository";

export const catalog = new Catalog(new JsonCatalogRepository(catalogJson));
