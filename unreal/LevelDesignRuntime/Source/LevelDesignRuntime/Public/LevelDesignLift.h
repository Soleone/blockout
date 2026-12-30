#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "LevelDesignLift.generated.h"

class UBoxComponent;
class UMaterialInterface;
class USceneComponent;
class UStaticMeshComponent;

/**
 * Generic playable vertical lift. Origin sits at the bottom floor surface;
 * TravelOffset points to the top floor surface. Stepping onto the platform
 * rides to the opposite end after a brief delay.
 */
UCLASS(Blueprintable)
class LEVELDESIGNRUNTIME_API ALevelDesignLift : public AActor
{
	GENERATED_BODY()

public:
	ALevelDesignLift();
	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Lift")
	FVector TravelOffset = FVector(0.0f, 0.0f, 500.0f);

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Lift")
	FVector PlatformSize = FVector(320.0f, 320.0f, 40.0f);

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Lift")
	float TravelSpeed = 350.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Lift")
	float PlateDelay = 0.45f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Lift")
	bool bStartAtTop = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Lift")
	TObjectPtr<UMaterialInterface> PlatformMaterial;

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Lift")
	void SendTo(float TargetAlpha);

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Lift")
	void Toggle();

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Lift")
	void SetAlphaImmediate(float Alpha);

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Lift")
	float GetCurrentAlpha() const { return CurrentAlpha; }

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Lift")
	bool IsSentToTop() const { return GoalAlpha > 0.5f; }

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Lift")
	void Rebuild();

private:
	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USceneComponent> Root;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USceneComponent> PlatformRoot;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UStaticMeshComponent> PlatformMesh;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UBoxComponent> PlateTrigger;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UBoxComponent> BottomCallTrigger;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UBoxComponent> TopCallTrigger;

	float CurrentAlpha = 0.0f;
	float GoalAlpha = 0.0f;
	float PlateCountdown = -1.0f;
	bool bMoving = false;
	bool bPlateOccupied = false;
	bool bPlateRearmed = true;

	void UpdatePlatformTransform();

	UFUNCTION()
	void OnPlateBegin(UPrimitiveComponent* Overlapped, AActor* Other, UPrimitiveComponent* OtherComp,
		int32 BodyIndex, bool bFromSweep, const FHitResult& Hit);

	UFUNCTION()
	void OnPlateEnd(UPrimitiveComponent* Overlapped, AActor* Other, UPrimitiveComponent* OtherComp, int32 BodyIndex);
};
